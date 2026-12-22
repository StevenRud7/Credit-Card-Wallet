# UI building blocks

Shared pieces for every page. Use these instead of hand-rolling headers, empty states or
tiles, so pages look and behave alike. The shadcn primitives (`button`, `card`, `tabs`,
`dialog`, `sheet`, `select`, `tooltip`, `progress`, `dropdown-menu`, …) live here too; add
more with `pnpm exec shadcn add <name>` from `apps/web`.

## Design rules

- **Color:** neutrals plus one accent (`primary`, indigo). Semantic colors are reserved:
  `success` (earned, good), `warning` (missed, caution), `destructive` (errors, removal). Each
  has a tinted background: `bg-primary-soft`, `bg-success-soft`, `bg-warning-soft`,
  `bg-destructive-soft`; put the base color's text on it. Never rely on color alone: pair it
  with a word or icon.
- **Charts:** `chart-1`…`chart-5` in order (never cycled), `chart-earned`, `chart-missed`,
  `chart-optimal`. Validated for color-vision deficiency in both themes.
- **Surfaces:** the page is `bg-background` (slightly tinted in light mode); content sits on
  `bg-card` with `shadow-xs ring-1 ring-foreground/8 rounded-xl`. Shadows: `shadow-xs|sm|md|lg`.
- **Type:** one `h1` per page (from `PageHeader`), `h2` per `Section`. Body text is
  `text-sm`/`text-base`; supporting text is `text-muted-foreground`. Money uses `tabular-nums`.
- **Spacing:** sections are `gap-10` apart (`SectionStack`), items inside `gap-4`.
- **Touch:** interactive things are at least 44px tall on touch screens (`pointer-coarse:min-h-11`
  where a control is smaller by default). Buttons: `size="lg"` is 44px.
- **Layout:** the root layout already provides the page container (`page-container`), the
  header, the footer and the mobile tab bar (`pb-tabbar` keeps content clear of it). Pages
  render their content directly; don't add another `max-w-*` wrapper.
- Plain language. Every screen has one obvious next action.

## PageHeader

`page-header.tsx`: title, one-line description, actions on the right (they wrap under on phones).

```tsx
<PageHeader
  title="My cards"
  description="The cards you have. Add one to see what it earns and where it overlaps."
  actions={<Button>Add a card</Button>}
/>
```

## Section / SectionStack

`section.tsx`: a titled block (`h2`) with optional description and actions. `card` wraps the
content in a surface.

```tsx
<SectionStack>
  <Section title="Best card by category" description="Use these at checkout." card>
    <BestCardTable />
  </Section>
  <Section title="Credits" actions={<Button variant="outline" size="sm">Manage</Button>}>
    <CreditsGrid />
  </Section>
</SectionStack>
```

## EmptyState

`empty-state.tsx`: icon, title, a sentence or two that teaches, one primary action (and an
optional secondary one). Use `headingLevel={3}` inside a `Section`.

```tsx
<EmptyState
  icon={CreditCard}
  title="Add your first card"
  action={<Button asChild><Link href="/wallet?add=1">Add a card</Link></Button>}
>
  Pick the cards you carry. We'll show what each earns and where they overlap.
</EmptyState>
```

## StatTile / StatGrid

`stat-tile.tsx`: label, value, hint, optional `tone` (`default | primary | success | warning |
destructive`) and `trend` (`{ direction: "up" | "down" | "flat", label, good? }`).

```tsx
<StatGrid columns={4}>
  <StatTile label="Earned" value={formatUsd(earned)} tone="success" hint="last 6 months" />
  <StatTile
    label="Missed"
    value={formatUsd(missed)}
    tone="warning"
    trend={{ direction: "down", label: "$12 less than last month", good: true }}
  />
</StatGrid>
```

## UrlTabs

`url-tabs.tsx`: shadcn/Radix tabs whose selection is `?tab=` (or `param`), so tabs are
linkable and survive reload. Uses `useSearchParams`: render inside `<Suspense>`.

```tsx
<Suspense fallback={<LoadingBlock />}>
  <UrlTabs values={["overlap", "gaps"]} defaultValue="overlap">
    <UrlTabsList>
      <UrlTabsTrigger value="overlap">Overlap</UrlTabsTrigger>
      <UrlTabsTrigger value="gaps">Gaps</UrlTabsTrigger>
    </UrlTabsList>
    <UrlTabsContent value="overlap">…</UrlTabsContent>
    <UrlTabsContent value="gaps">…</UrlTabsContent>
  </UrlTabs>
</Suspense>
```

`resolveTab(raw, values, fallback)` is exported for server pages that read `searchParams`.

## Checklist

`steps.tsx`: onboarding progress. The first unfinished step is highlighted as the next one;
undone steps with `href` become links.

```tsx
<Checklist
  title="Get started"
  items={[
    { id: "cards", title: "Add your cards", done: cards > 0, href: "/wallet", cta: "Add cards" },
    { id: "spend", title: "Tell us how you spend", done: hasSpend, href: "/spending" },
    { id: "next", title: "See your next best card", done: false, href: "/next", cta: "See it" },
  ]}
/>
```

## InlineNotice

`inline-notice.tsx`: tone `info | warn | success | error` (error is announced with
`role="alert"`), optional title and action.

```tsx
<InlineNotice tone="warn" title="Estimates only">
  Card terms change. Verify with the issuer before applying.
</InlineNotice>
```

## LoadingBlock / ErrorBlock

`status-blocks.tsx`: loading placeholders shaped like the content (`variant="rows" | "tiles" |
"panel"`) and a plain-language error with an optional retry.

```tsx
if (query.isPending) return <LoadingBlock variant="tiles" rows={4} label="Loading your rewards" />;
if (query.isError)
  return (
    <ErrorBlock onRetry={() => void query.refetch()} retrying={query.isFetching}>
      {errorMessage(query.error)}
    </ErrorBlock>
  );
```

## Navigation

The five destinations and their active-path rules are in `src/lib/nav.ts` (`PRIMARY_NAV`,
`isNavActive`). The header, the mobile tab bar and the account menu read from there.
