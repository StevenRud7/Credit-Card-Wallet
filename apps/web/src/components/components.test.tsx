import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { earnLabel, earnLines, rate } from "@/components/catalog-cards-list";
import { DraftBanner } from "@/components/draft-banner";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { formatDate, formatUsd } from "@rp/shared/format";

describe("GenericCard", () => {
  it("shows name, issuer and network as text, with no images", () => {
    const { container } = render(
      <GenericCard name="Gold Card" issuer="American Express" network="Amex" color="#b8860b" />,
    );
    const card = screen.getByRole("img", { name: "Gold Card by American Express, Amex" });
    expect(card).toHaveTextContent("Gold Card");
    expect(card).toHaveTextContent("American Express");
    expect(card).toHaveTextContent("Amex");
    expect(container.querySelector("img, picture, image")).toBeNull();
    // Only decorative glyphs (the contactless mark), hidden from assistive tech.
    for (const svg of container.querySelectorAll("svg")) {
      expect(svg).toHaveAttribute("aria-hidden");
      expect(svg.querySelector("text")).toBeNull();
    }
  });

  it.each(["sm", "md", "lg"] as const)("renders at size %s with the new optional props", (size) => {
    const { container } = render(
      <GenericCard
        name="Venture X"
        issuer="Capital One"
        network="Visa"
        color="#2f4858"
        annualFeeCents={39500}
        size={size}
      />,
    );
    const card = screen.getByRole("img", { name: "Venture X by Capital One, Visa" });
    expect(card).toHaveAttribute("data-issuer", "capital-one");
    expect(card).toHaveAttribute("data-material", "metal");
    expect(container.textContent).not.toMatch(/\d/);
  });

  it("never renders digits that could look like a card number", () => {
    const { container } = render(
      <GenericCard name="Test" issuer="Bank" network="Visa" color="#22314f" nickname="Daily" />,
    );
    expect(container.textContent).not.toMatch(/\d{4}/);
  });
});

describe("LastVerifiedBadge", () => {
  it("formats the verification date", () => {
    render(<LastVerifiedBadge date="2026-12-01" />);
    expect(screen.getByText(/Last verified/)).toHaveTextContent("Last verified: Dec 1, 2026");
  });

  it("flags unverified data", () => {
    render(<LastVerifiedBadge date={null} />);
    expect(screen.getByText("Not yet verified")).toBeInTheDocument();
  });
});

describe("legal drafts and formatting", () => {
  it("marks drafts as requiring legal review", () => {
    render(<DraftBanner />);
    expect(screen.getByRole("note")).toHaveTextContent(
      "DRAFT — requires legal review before launch",
    );
  });

  it("formats cents and calendar dates", () => {
    expect(formatUsd(150000)).toBe("$1,500.00");
    expect(formatDate("2026-01-01")).toBe("Jan 1, 2026");
  });
});

describe("catalog card text", () => {
  const earn = {
    multiplier: "5",
    match_type: "portal",
    category: "Hotels",
    merchant: null,
    cap_cents: null,
    cap_period: null,
    rate_after_cap: null,
    requires_activation: false,
    apple_pay_only: false,
    notes: null,
  } as const;

  it("labels portal and base earn rules", () => {
    expect(earnLabel(earn)).toBe("Hotels booked through the issuer's travel portal");
    expect(earnLabel({ ...earn, match_type: "base", category: null })).toBe("Everything else");
  });

  it("groups same-rate merchant rules and labels rotating rules", () => {
    const merchant = (name: string) => ({
      ...earn,
      match_type: "merchant" as const,
      category: null,
      merchant: name,
      multiplier: "3",
      notes: "Top streaming",
    });
    const lines = earnLines([
      merchant("Netflix"),
      merchant("Hulu"),
      { ...earn, match_type: "rotating", category: null },
    ]);
    expect(lines.map((l) => l.label)).toEqual([
      "Netflix, Hulu",
      "Rotating quarterly categories (activate each quarter)",
    ]);
  });

  it("shows cash back as percent and points as multipliers", () => {
    expect(rate("2", "cash")).toBe("2%");
    expect(rate("4", "points")).toBe("4x");
  });
});
