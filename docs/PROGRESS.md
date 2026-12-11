# Progress

## Phase 0: Foundation (in progress)

| Step                      | Status      |
| ------------------------- | ----------- |
| 1. Plan                   | ✅ Approved |
| 2. Repo init              | ✅ Done     |
| 3. Infra                  | ⏳ Next     |
| 4. Backend skeleton       | —           |
| 5. Database schema        | —           |
| 6. Domain engine scaffold | —           |
| 7. API client generation  | —           |
| 8. Web skeleton           | —           |
| 9. Mobile skeleton        | —           |
| 10. Card data tooling     | —           |
| 11. First verified cards  | —           |
| 12. CI                    | —           |
| 13. Wrap-up               | —           |

### Decisions made during Phase 0

- LICENSE: All rights reserved (proprietary).
- Git: commit directly on `main`; no PRs. A GitHub remote will be added when provided.
- Placeholder name `rewards-planner`, npm scope `@rp/`.
- Toolchain (pinned at install time): pnpm 12.29.0, turbo 2.11.14, prettier 3.10.2, uv 0.13.14, Python 3.15.2 (pending a dependency wheel check in step 4), gitleaks 8.30.x, pre-commit 4.7.0.
- Windows note: `corepack enable` needs admin rights, so pnpm was installed with winget instead. The `packageManager` field in `package.json` still pins the version.

### Open questions

- Category taxonomy tweaks; default cents-per-point sources (step 10).
- TOTP MFA in Phase 1 or Phase 2.
