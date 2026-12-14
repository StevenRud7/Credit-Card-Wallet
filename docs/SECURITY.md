# Security & privacy

Specification: PROJECT_BRIEF.md Sections 2 and 10. This page documents **what is implemented** and where. It is updated as features land.

## What we never store

No card numbers, last-4 digits, CVVs, expiration dates, account numbers, or bank/issuer credentials. Credit scores are stored only as ranges. There is no bank linking of any kind.

## Authentication (`apps/api/src/app/auth/`)

| Piece                                                                                                      | Status    | Where                                                                          |
| ---------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------ |
| `AuthProvider` interface + `CurrentUser`                                                                   | ✅        | `auth/base.py`                                                                 |
| `dev_local` provider (every request = the seeded dev user)                                                 | ✅        | `auth/dev_local.py`                                                            |
| Startup guard: `dev_local` refuses `APP_ENV=staging\|production`                                           | ✅ tested | `assert_dev_local_allowed`                                                     |
| Loud startup warning while `dev_local` is active                                                           | ✅        | `warn_dev_local_active`                                                        |
| `accounts` provider: Bearer header or `rp_session`/`__Host-rp_session` cookie → SHA-256 → `SessionStore`   | ✅ tested | `auth/accounts.py`                                                             |
| SQL `SessionStore` (live sessions only: not revoked/expired, user active)                                  | ✅ tested | `auth/session_store.py`                                                        |
| Endpoints: register, verify-email, resend-verification, login, logout, logout-all, password reset, session | ✅ tested | `api/v1/auth.py`, `services/accounts.py`                                       |
| CSRF (double-submit `rp_csrf` cookie ↔ `X-CSRF-Token` on cookie-authenticated unsafe requests)             | ✅ tested | `auth/csrf.py`, checked in `get_current_user`                                  |
| Redis rate limits (fixed window, per client address and per account)                                       | ✅ tested | `services/rate_limit.py`                                                       |
| `/me`: profile, edit, JSON export, delete (password required)                                              | ✅ tested | `api/v1/me.py`, `services/profile.py`                                          |
| `rotate-email-keys` maintenance command                                                                    | ✅ tested | `scripts/rotate_email_keys.py`                                                 |
| TOTP two-factor sign-in (accounts mode), recovery codes                                                    | ✅ tested | `services/mfa.py`, `security/totp.py`, `security/envelope.py`, `api/v1/mfa.py` |

### Accounts-mode behavior

- **Mode:** the endpoints exist only with `AUTH_MODE=accounts`; in `dev_local` they return 404. The startup check refuses accounts mode without `EMAIL_ENC_MASTER_KEY` and `EMAIL_INDEX_KEY`.
- **Registration and reset don't reveal accounts:**
  - Register and request-password-reset answer `202` with the same body whether or not the email exists.
  - Register always hashes the password.
  - If the email is taken, nothing is created; the owner gets an "already have an account" email.
- **Login doesn't reveal accounts:**
  - Unknown emails run a dummy argon2 verify.
  - Wrong password and unknown email return the same `401` detail.
  - Failed logins are audited without the email.
- **Sessions:**
  - Opaque 256-bit tokens, stored as SHA-256 and revocable.
  - A login replaces the session it was made from (rotation).
  - A password reset revokes every session.
  - `logout-all` signs out everywhere.
  - Only a coarse "Browser on OS" label is kept; never the raw User-Agent or the IP address.
- **Cookies (web):**
  - Session: `rp_session` (`__Host-rp_session` in staging/production), `HttpOnly` and `SameSite=Lax`.
  - `Secure` in staging/production.
  - The readable `rp_csrf` cookie carries the CSRF token.
  - The web client echoes it automatically (`apps/web/src/lib/api.ts`).
- **Mobile:** `client: "mobile"` returns a bearer token in the body (no cookie). Bearer requests need no CSRF token.
- **One-time links:**
  - Verification links last 24 h and reset links 60 min (configurable).
  - Single-use, stored hashed; issuing a new link voids the older ones.
  - A completed reset also marks the email verified, because the link proved control of the mailbox.
- **Rate limits:**

  | Action           | Limit                                                                                |
  | ---------------- | ------------------------------------------------------------------------------------ |
  | Register         | 5 per hour per client                                                                |
  | Login            | 20 per 15 min per client, 8 per 15 min per account                                   |
  | Reset request    | 10 per hour per client, 3 per hour per account                                       |
  | Verification     | 20 per hour per client                                                               |
  | 2FA code         | 20 per 15 min per client, 5 per 5 min per pending sign-in, 10 per 15 min per account |
  | Merchant reports | 20 per hour per user                                                                 |
  | Data reports     | 10 per hour per user                                                                 |
  - Redis keys hold only a SHA-256 of the identifier and expire with the window.
  - Exceeding a limit returns `429` with `Retry-After`.

- **Email sending:**
  - Over SMTP (`services/mailer.py`; Mailpit locally, a provider pre-launch).
  - The address is decrypted only inside `send_to_user` (sending purpose) and is never logged.
  - Delivery failures are logged without it.
- **Export:**
  - `GET /me/export` returns the profile, your own email, and every table with a `user_id`.
  - Excluded: sessions, tokens, password hashes, email ciphertext and blind index, MFA secrets.
  - Binary values are never exported.
- **Deletion:**
  - `DELETE /me` requires the password.
  - It deletes the `user_emails` row first, then the user; everything else cascades.
  - The local dev user can't be deleted.
- **Key rotation:**
  - Set `EMAIL_ENC_PREVIOUS_KEYS="1:<old>"`, a new `EMAIL_ENC_MASTER_KEY`, and `EMAIL_ENC_KEY_VERSION=2`.
  - Run `uv run python -m app.scripts.rotate_email_keys`, then drop the old key.
  - Only data keys are re-wrapped.
- **Pre-launch:** the API and web must share a site (e.g. `app.example.com` + `api.example.com`) so `SameSite=Lax` cookies and the readable CSRF cookie work. Locally both are `localhost`.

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

### Two-factor sign-in (TOTP)

- **Algorithm:** RFC 6238 (SHA1, 6 digits, 30 s steps, ±1 step), checked against the RFC 6238/4226 test vectors (`tests/security/test_totp.py`). No third-party OTP library.
- **Secret storage:** envelope-encrypted (`security/envelope.py`, same `KeyProvider`), bound to the purpose `mfa_totp` and the user. `rotate_email_keys` re-wraps it.
- **Setup:** needs the password. 2FA turns on only after the first valid code.
- **Sign-in:**
  - The password step returns a 5-minute hashed `mfa_login` one-time token instead of a session.
  - The second step takes an app code or a recovery code.
  - Enumeration resistance is unchanged: the challenge appears only after a correct password.
- **No replay:** each code is used at most once (atomic compare-and-set on the time step).
- **Recovery codes:** 10 codes of 80 bits, stored as SHA-256, single use. Using one emails the owner.
- **Turning off / new recovery codes:** needs the password plus a code.
- Turning 2FA on or off sends an email.

### Reports and moderation

- **Report text:** length-limited, with control and bidi characters removed. Card-number-like digits are refused. It is rendered only as text.
- **Source links:** must be http(s) with no credentials.
- **Admin access:** admins read reports across users only through `repositories/moderation.py`, which opts out of the user-scope guard explicitly and sits behind `require_admin` (404 for others). It never returns a reporter's identity.
- **Audit:** every moderation action writes an `audit_events` row with the report id only.

### CSV import

- **In the browser:** files are parsed there and never uploaded. Columns whose header names a card or account number, CVV, expiry or last 4 are refused, and number-like runs are scrubbed from descriptions.
- **API:** accepts only normalized rows (unknown fields refused), at most 1,000 per request. Text with a 12–19 digit run or a masked card number is refused with a 422 that never echoes the value.
- **Undo:** an import is undone as a whole batch.

## Logging (`app/logging_config.py`, `app/security/redaction.py`)

- Every handler formats through a redacting formatter.
- Email-shaped strings and 12–19-digit runs (including space/dash-separated card groupings) are replaced in the **final** output: message, args, and tracebacks.
- Development logs are human-readable; other environments emit JSON lines.
- SQLAlchemy logs are capped at WARNING, so bound parameters never reach the log.
- Redaction also removes `otpauth://` URIs, base32 TOTP secrets and recovery codes. The data export excludes `mfa_recovery_codes`.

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
- **Personal card edits** (`user_earn_rules`, `user_hidden_earn_rules`, `user_rotating_quarters`) are user-owned rows with same-user FKs to the wallet card. The engine loader applies them only to that user's wallet card. Users can never write to the shared catalog tables, and a test checks another user sees only the catalog's rules.
- Admin dependency returns 404, not 403, for non-admins.
- **Schema guard test** (`tests/db/test_models.py`):
  - It fails if any column looks like a card/account number, last-4, CVV, expiration, SSN, exact credit score, plain email, or IP address.
  - It also checks that every user-owned table has an indexed, cascading `user_id`.

## Secrets

- `.env` is git-ignored. `pnpm env:init` generates 32-byte random keys and never overwrites existing values.
- gitleaks runs in pre-commit (and CI from step 12).
