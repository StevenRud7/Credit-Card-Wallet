import type { components } from "@rp/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddCardDialog } from "@/components/wallet-panel";
import { HOUSEHOLD_KEY } from "@rp/shared/planner";

type CatalogCard = components["schemas"]["CatalogCard"];

function card(slug: string, name: string): CatalogCard {
  return {
    slug,
    name,
    issuer: "Example Bank",
    network: "visa",
    color: "#1e4fa3",
    annual_fee_cents: 0,
    program: { name: "Example Points" },
  } as unknown as CatalogCard;
}

const cards = [card("one", "Card One"), card("two", "Card Two"), card("three", "Card Three")];

function client() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(["catalog", "cards", {}], { cards });
  qc.setQueryData(HOUSEHOLD_KEY, { members: [] });
  return qc;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function renderDialog() {
  const container = document.createElement("div");
  document.body.append(container);
  act(() => {
    createRoot(container).render(
      <QueryClientProvider client={client()}>
        <AddCardDialog
          open
          onOpenChange={vi.fn()}
          preselect=""
          ownedSlugs={new Set()}
          onAdded={vi.fn()}
        />
      </QueryClientProvider>,
    );
  });
  return document.body;
}

describe("AddCardDialog", () => {
  it("anchors each hidden radio to its own row, so it can't stretch the dialog", () => {
    // The radios are sr-only (position: absolute). Without a positioned row they were
    // placed against the scrolling dialog, which added a tall blank area and made
    // picking a card jump to the bottom of it.
    const body = renderDialog();
    const radios = body.querySelectorAll<HTMLInputElement>('input[name="card_slug"]');
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      expect(radio.closest("label")?.className).toMatch(/(^|\s)relative(\s|$)/);
    }
  });

  it("brings the open date and nickname into view after a card is picked", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };

    const body = renderDialog();
    const row = body.querySelectorAll("label")[1];
    act(() => {
      row?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });

    const date = body.querySelector('input[name="opened_on"]');
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]?.contains(date)).toBe(true);
    expect(scrolled[0]?.querySelector('input[name="nickname"]')).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
