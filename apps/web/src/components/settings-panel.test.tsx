import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SettingsPanel } from "@/components/settings-panel";
import { ME_QUERY_KEY, type Me } from "@/lib/auth";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}));

function client(me?: Me) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  if (me) qc.setQueryData(ME_QUERY_KEY, me);
  return qc;
}

const me = {
  id: "u1",
  email: "ada@example.com",
  display_name: "Ada",
  timezone: "America/New_York",
  theme: "dark",
} as unknown as Me;

describe("SettingsPanel", () => {
  it("hydrates without a mismatch when /me is already cached in the browser", async () => {
    // The server renders with an empty cache (the Suspense boundary's first pass)...
    const html = renderToString(
      <QueryClientProvider client={client()}>
        <SettingsPanel />
      </QueryClientProvider>,
    );
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.append(container);

    // ...while the browser hydrates it late, after another component cached /me.
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(
        container,
        <QueryClientProvider client={client(me)}>
          <SettingsPanel />
        </QueryClientProvider>,
        {
          onRecoverableError: (error) => {
            errors.push(error);
          },
        },
      );
      await Promise.resolve();
    });

    expect(errors).toEqual([]);
    // After hydration the real settings show.
    expect(container.textContent).toContain("Appearance");
    expect(container.textContent).toContain("Time zone");
    container.remove();
  });
});
