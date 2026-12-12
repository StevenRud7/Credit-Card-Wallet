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

- ESLint 9 is deprecated; ESLint 10 is current. Next.js's and Expo's lint presets bundle plugins (`eslint-plugin-react`, `eslint-plugin-jsx-a11y`, `eslint-plugin-import`) that still declare `eslint <=9` as a peer.
- **Most rules work on ESLint 10, but not all.** `react/display-name` crashed with `context.getFilename is not a function`, because ESLint 10 removed that API.
- We use **ESLint 10** and wrap every framework-preset plugin (except the already-native `@typescript-eslint`) with the official `@eslint/compat` `fixupPluginRules` shim. This is done in `@rp/config`'s `createConfig`.
- Verified by linting a probe file: `react/display-name`, `react/jsx-key`, a11y and Next rules all report correctly.
- Scoped `:peer` overrides in `pnpm-workspace.yaml` record the widened peer ranges.
- Web component tests use **happy-dom** instead of jsdom 31, which requires Node >= 22.22.2 (this machine has 22.17.0).
