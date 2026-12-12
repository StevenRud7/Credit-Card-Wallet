# ADR 0003: TypeScript 6.0 and ESLint 10 (lint-toolchain compatibility)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The latest TypeScript is 7.0.x, the native compiler port. As of today the lint toolchain caps TypeScript below 7:

- `typescript-eslint` 8.75 supports `>=4.8.4 <6.1.0`.
- `eslint-config-next` 16.5 supports `>=4.8.4 <6.1.0`.

`openapi-typescript` 7.13 declares `typescript ^5.x` as a peer.

## Decision

- Use **TypeScript 6.0.3** across the monorepo. It's the newest version every tool supports.
- `openapi-typescript` runs fine on 6.x, so a scoped pnpm override (`openapi-typescript>typescript:peer`) widens its peer range instead of pinning an older compiler.
- CI's generated-client drift check (`pnpm gen:client:check`) proves generation still works.

## Consequences

- Revisit when `typescript-eslint` supports TypeScript 7. The upgrade should be a version bump plus fixing any new type errors.
- Each package lists `typescript` as a devDependency at the same exact version.

## Addendum: ESLint 10 (2026-12-12)

- ESLint 9 is deprecated; ESLint 10 is current. Next.js's lint plugins (`eslint-plugin-react`, `eslint-plugin-jsx-a11y`, `eslint-plugin-import`) still declare `eslint <=9` as a peer.
- We tested them on ESLint 10 by linting a probe file that triggers react, a11y and Next rules. All reported correctly.
- So we use **ESLint 10**, with scoped `:peer` overrides in `pnpm-workspace.yaml`. CI lint keeps verifying that this works.
- Web component tests use **happy-dom** instead of jsdom 31, which requires Node >= 22.22.2 (this machine has 22.17.0).
