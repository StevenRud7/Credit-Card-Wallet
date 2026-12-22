import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PREFERENCES_KEY, SettingsPanel } from "@/components/settings-panel";
import { api } from "@/lib/api";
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

describe("Reminders", () => {
  it("shows a switch per reminder kind and saves just the one you change", async () => {
    const qc = client(me);
    qc.setQueryData(PREFERENCES_KEY, {
      signup_bonus_deadline: true,
      credit_reset: true,
      annual_fee_upcoming: false,
      rotating_activation: true,
    });
    const put = vi.spyOn(api, "PUT").mockResolvedValue({
      data: {
        signup_bonus_deadline: true,
        credit_reset: false,
        annual_fee_upcoming: false,
        rotating_activation: true,
      },
      error: undefined,
      response: new Response(),
    });
    const container = document.createElement("div");
    document.body.append(container);
    await act(async () => {
      createRoot(container).render(
        <QueryClientProvider client={qc}>
          <SettingsPanel />
        </QueryClientProvider>,
      );
      await Promise.resolve();
    });
    const switches = [...container.querySelectorAll<HTMLInputElement>('input[role="switch"]')];
    expect(switches).toHaveLength(4);
    expect(switches.map((s) => s.checked)).toEqual([true, true, false, true]);
    expect(container.textContent).toContain("Credits about to reset");
    await act(async () => {
      switches[1]?.click();
      await Promise.resolve();
    });
    expect(put).toHaveBeenCalledWith("/api/v1/me/notification-preferences", {
      body: { credit_reset: false },
    });
    container.remove();
    put.mockRestore();
  });
});
