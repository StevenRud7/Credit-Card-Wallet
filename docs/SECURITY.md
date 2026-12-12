# Security & privacy

Specification: PROJECT_BRIEF.md Sections 2 and 10. This page documents **what is implemented** and where. It is updated as features land.

## What we never store

No card numbers, last-4 digits, CVVs, expiration dates, account numbers, or bank/issuer credentials. Credit scores are stored only as ranges. There is no bank linking of any kind.

## Authentication (`apps/api/src/app/auth/`)

| Piece                                                                                                    | Status      | Where                      |
| -------------------------------------------------------------------------------------------------------- | ----------- | -------------------------- |
| `AuthProvider` interface + `CurrentUser`                                                                 | ✅          | `auth/base.py`             |
| `dev_local` provider (every request = the seeded dev user)                                               | ✅          | `auth/dev_local.py`        |
| Startup guard: `dev_local` refuses `APP_ENV=staging\|production`                                         | ✅ tested   | `assert_dev_local_allowed` |
| Loud startup warning while `dev_local` is active                                                         | ✅          | `warn_dev_local_active`    |
| `accounts` provider: Bearer header or `rp_session`/`__Host-rp_session` cookie → SHA-256 → `SessionStore` | ✅ skeleton | `auth/accounts.py`         |
| SQL `SessionStore` (live sessions only: not revoked/expired, user active)                                | ✅ tested   | `auth/session_store.py`    |
| Register/login/logout/reset endpoints, CSRF, rate limits                                                 | ⏳ Phase 1  |                            |

## Cryptographic primitives (`apps/api/src/app/security/`)

- **Passwords:** argon2id, RFC 9106 low-memory profile (t=3, m=64 MiB, p=4) via argon2-cffi.
  - Input is NFKC-normalized.
  - Length must be 12–256 characters.
  - Passwords on the bundled common-password list (SecLists 10k, MIT) are rejected.
  - `needs_rehash` upgrades old hashes on login.
  - A dummy verify on unknown accounts equalizes timing, which resists account enumeration.
- **Tokens:** `secrets.token_urlsafe(32)` gives 256 bits of entropy. Only `SHA-256(token)` is stored. Comparison is constant-time.
- **Email encryption (envelope):**
  - Each email gets a random AES-256-GCM data key (DEK).
  - The ciphertext's associated data is bound to the owner's `user_id`, so ciphertexts can't be moved between rows.
  - The DEK is wrapped with the master key of `key_version`, with its associated data bound to `user_id` and the version.
  - Rotation (`rewrap_email_key`) re-wraps DEKs only; the plaintext is never produced.
  - Master keys come from a `KeyProvider`: `EnvKeyProvider` in dev, a KMS later.
  - **Schema note:** `user_emails` has one more column than the brief lists, `email_wrapped_key` (the wrapped DEK). `mfa_totp` stores its secret the same way.
- **Blind index:** `HMAC-SHA256(trim+lowercase(email), EMAIL_INDEX_KEY)`, using a separate key from encryption. No provider-specific normalization.
- **Decryption is restricted:**
  - Only `app/services/email_access.py` may call `decrypt_email`, for two purposes: sending mail, and a user viewing their own settings.
  - An AST test fails the build if any other module references it (`tests/security/test_email_access_guard.py`).

## Logging (`app/logging_config.py`, `app/security/redaction.py`)

- Every handler formats through a redacting formatter.
- Email-shaped strings and 12–19-digit runs (including space/dash-separated card groupings) are replaced in the **final** output: message, args, and tracebacks.
- Development logs are human-readable; other environments emit JSON lines.
- SQLAlchemy logs are capped at WARNING, so bound parameters never reach the log.

## HTTP hardening (`app/main.py`, `app/middleware.py`, `app/errors.py`)

- **CORS:** a strict allow-list from `CORS_ORIGINS`, with credentials allowed.
- **Security headers:** `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `COOP: same-origin`, and a restrictive `Permissions-Policy`.
  - API responses get `CSP: default-src 'none'` and `Cache-Control: no-store`.
  - HSTS is sent in production.
  - API docs are served only in development and test.
- **Request size limit:** `MAX_REQUEST_BYTES` (default 1 MiB). It covers both a declared Content-Length and streamed bodies, and responds 413 as problem+json.
- **Errors:** RFC 9457 problem details.
  - Validation errors never echo rejected input values.
  - Unexpected errors return a generic 500. Details go only to the redacted log.

## Web app (`apps/web/next.config.ts`)

- Security headers: CSP (`default-src 'self'`, `connect-src` limited to the API origin, `frame-ancestors 'none'`, `object-src 'none'`), `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`. HSTS is sent in production.
- `script-src` currently allows `'unsafe-inline'`, which Next.js hydration needs without nonces. **Pre-launch:** move to a nonce-based CSP via `proxy.ts`.
- No referral or affiliate links. The generic card visual never renders logos or digits.

## Mobile app

- Accounts-mode bearer tokens are stored only in the OS keychain/keystore (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`), never in AsyncStorage.

## Authorization and data isolation

- **`UserOwnedRepository`** (`app/repositories/base.py`):
  - It cannot be built without a `user_id`.
  - Every query is scoped to that user, and the repository (never the input) sets ownership.
  - Another user's row reads as "not found", which callers return as 404.
- **User-scope guard** (`app/db/user_scope_guard.py`):
  - Every ORM SELECT/UPDATE/DELETE that touches a `UserOwnedMixin` table must contain `<table>.user_id = :param`. Otherwise it raises _before_ reaching the database.
  - This also blocks `session.get()` and join conditions that compare `user_id` to another column.
  - Cross-user access (admin, background jobs) must opt out explicitly with `SKIP_USER_SCOPE_CHECK`.
- **Database-level same-user foreign keys:**
  - References between a user's own rows (member, wallet card, recurring bill, import batch) are composite FKs on `(user_id, id)`.
  - Postgres rejects cross-user references even if application checks are bypassed. See [ADR 0002](adr/0002-user-data-isolation.md).
- Admin dependency returns 404, not 403, for non-admins.
- **Schema guard test** (`tests/db/test_models.py`):
  - It fails if any column looks like a card/account number, last-4, CVV, expiration, SSN, exact credit score, plain email, or IP address.
  - It also checks that every user-owned table has an indexed, cascading `user_id`.

## Secrets

- `.env` is git-ignored. `pnpm env:init` generates 32-byte random keys and never overwrites existing values.
- gitleaks runs in pre-commit (and CI from step 12).
