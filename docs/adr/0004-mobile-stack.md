# ADR 0004: Mobile stack versions and monorepo setup

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The mobile app uses Expo (SDK 58: React Native 0.88.2, React 19.3.0, TypeScript 6.0.3) with Expo Router, TanStack Query, the shared `@rp/api-client` and `@rp/design-tokens`, and Victory Native XL for charts. The brief asks for the latest compatible versions.

## Decisions

1. **Skia + Victory Native.** React Native Skia was renamed from `@shopify/react-native-skia` to the unscoped `react-native-skia` (same maintainers). Victory Native 43+ requires the unscoped package (>= 2.15.5). Expo SDK 58 bundles the scoped package at 2.14.0, and that's what Expo Go ships. We use:
   - **`@shopify/react-native-skia` 2.14.0**, the version Expo SDK 58 supports.
   - **`victory-native` 42.0.1** (Aug 2026), the newest release built for the scoped Skia package.
   - Revisit when Expo adopts the unscoped package. The upgrade is victory-native 44+ plus `react-native-skia`.
2. **pnpm isolated installs work.** No `node-linker=hoisted` is needed. Expo's Metro defaults handle the pnpm workspace: `expo export` bundles iOS and Android, and `expo-doctor` passes 20/20 checks.
3. **`@react-native/metro-config` is pinned to the React Native version (0.88.2).** It's an optional peer of RN's CLI plugin that pnpm otherwise resolves to the newest release.
4. **Root `.env` for mobile.** `metro.config.js` loads `EXPO_PUBLIC_*` values from the monorepo's root `.env`, keeping one config source. Expo only reads `apps/mobile/.env*`.
5. **Linting.** `eslint-config-expo` plus our strict TypeScript rules, on ESLint 10. Legacy plugins are wrapped with `@eslint/compat`'s `fixupPluginRules` (see ADR 0003 addendum).
6. **Tests.** Jest via `jest-expo` plus React Native Testing Library, as the brief specifies.

## Consequences

- Devices need Expo Go for SDK 58, or a dev build.
- Testing on a physical device requires the API on the LAN (`pnpm dev:api:lan`) and `EXPO_PUBLIC_API_URL=http://<LAN IP>:8000`. In `dev_local` mode, anyone on that network acts as the dev user, so only use it on a trusted network.
