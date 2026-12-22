# Mobile app (apps/mobile)

Expo SDK 58 + Expo Router, tested in **Expo Go on iPhone**. Everything here must work in Expo Go: no custom native code, no development build. The app follows Apple's Human Interface Guidelines for iOS 26 (Liquid Glass) and degrades cleanly on older iOS and on Android.

## Layout

```
src/app/                 routes only (thin: import a screen from features/)
  _layout.tsx            providers, session gate, root stack (sheets, settings, sign-in)
  (tabs)/_layout.tsx     native tab bar: Home, Cards, Spending, Plan, Best card (search tab)
  (tabs)/(home,cards,spending,plan,search)/_layout.tsx   one stack per tab
  (tabs)/(home)/index.tsx ... (search)/search.tsx      tab roots
  (tabs)/(home,cards,spending,plan,search)/wallet/[id].tsx, card/[slug].tsx  shared routes
  add-card.tsx, add-spending.tsx   form sheets
  settings/              modal with its own stack
  sign-in.tsx            accounts mode only
src/features/<area>/     screens and components for one area, with their tests
src/components/          cross-feature components (card-art)
src/ui/                  the design system (below)
src/lib/                 api client, session, query keys, link mapping
src/test/                jest setup (native mocks), render helper, API stub
```

Pure logic shared with the web lives in `packages/shared` (`@rp/shared/*`): formatting, card looks, earn and bonus text, planner, tracker and recommendation helpers. Reuse it; don't fork it. Mobile-only helpers go in the feature folder.

## Liquid Glass: where it goes

- **System-provided glass, always preferred:** the tab bar (`NativeTabs`), header bar buttons and menus (`Stack.Toolbar` with `Stack.Toolbar.Button` / `Menu` / `MenuAction`), sheets (`presentation: "formSheet"`), the search bar (`headerSearchBarOptions` or `Stack.SearchBar`), native controls (`Segmented`, `Switch`, the date picker). Don't draw custom backgrounds behind them.
- **`<Glass>` (src/ui/glass.tsx), sparingly:** only for small floating controls over rich visuals (a control on the card art, a floating action over a scrolling list). `variant="clear"` only over imagery; `regular` otherwise. Never stack glass on glass. Never use it for content (lists, tiles, text blocks).
- **Content layer:** inset grouped sections (`Section`/`Row`), tiles (`Stat`), capsule buttons (`Button`). They use the iOS semantic colors, so Dark Mode and Increase Contrast work automatically.
- Color in controls is judicious: the brand tint marks the one primary action and selection. Status color always comes with words (a `Badge` label, not color alone).

## Building a screen

- Start from `features/home/home-screen.tsx`, the reference screen.
- `Screen` scrolls under the large-title header with `contentInsetAdjustmentBehavior="automatic"`; pass `onRefresh` for pull to refresh and `disclaimer` (or `disclaimer="issuer"` on card screens).
- Tab roots get large titles (set in the tab stack layout). Pushed screens set a short title with `<Stack.Screen options={{ title }} />` from the page.
- Header actions: `<Stack.Toolbar placement="right">` with SF Symbol `icon`s and an `accessibilityLabel`. Add is `plus`, more is `ellipsis` (a `Stack.Toolbar.Menu`), close is via sheet swipe or a Done button (`variant="done"`).
- Forms open as **sheets** (grabber, swipe to dismiss, medium and large detents). Cancel on the leading edge, Save/Done on the trailing edge; Save is disabled until valid. Confirm dismissing unsaved changes. Use `Section` + `Field` rows, the native date picker (`@react-native-community/datetimepicker`, compact on iOS), `Switch` for on/off.
- Destructive actions: swipe actions or a destructive menu item, then `Alert.alert` with a destructive button. Never a one-tap delete.
- States: `QueryView` (or `Loading` / `ErrorState` / `EmptyState`). Every empty state says what to do next and offers the action.
- Lists of many items: `FlatList`/`SectionList` with `contentInsetAdjustmentBehavior="automatic"`; rows from `Row`. Don't nest them in `Screen`'s ScrollView.
- Navigation: `router.push` for drill-in, sheets for create/edit, `toAppHref()` for hrefs coming from `@rp/shared`.
- Haptics: `haptic.selection()` on choices, `haptic.success()` after a save, `haptic.error()` on failure. Not on scroll or plain navigation.

## Accessibility (required)

- Touch targets ≥ 44 pt (`HIT`). Every icon-only control has an `accessibilityLabel`; meters and charts have a text summary.
- Text uses `Txt` (Dynamic Type; `numeric` for money). Don't hard-limit font scaling except inside the card art.
- Respect Reduce Transparency (handled in `Glass`) and Reduce Motion (`useReduceMotion` for any custom animation).

## Data and rules

- Money is integer cents; format with `formatUsd`. Dates are ISO calendar dates; format with `formatDate`.
- API via `api` from `@/lib/api` with `unwrap`; query keys from `@/lib/keys` (same as the web) so invalidation matches. After a mutation, invalidate the same keys the web does.
- Every card shows `LastVerified` and the issuer disclaimer. No card numbers, last-4, CVV, expiry or account numbers anywhere, and no referral or tracking links (issuer links open in `expo-web-browser`).

## Tests

- Jest (`pnpm --filter @rp/mobile test`). Native view modules are mocked in `src/test/setup.tsx`.
- Screen tests: `mockApi({ "GET /api/v1/...": body })` plus `renderScreen({ route: Component }, { initialUrl })` (src/test). Assert content, labels and the API calls a mutation makes.
- Before handing work over: `pnpm --filter @rp/mobile typecheck`, `lint`, `test`, and `pnpm --filter @rp/mobile exec expo export --platform ios --output-dir <temp>`, which must bundle.
