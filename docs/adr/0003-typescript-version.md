# ADR 0003: TypeScript 6.0 (not 7.0) for now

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
