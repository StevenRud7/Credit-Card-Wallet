import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DraftBanner } from "@/components/draft-banner";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { formatDate, formatUsd } from "@/lib/format";

describe("GenericCard", () => {
  it("shows name, issuer and network as text, with no images", () => {
    const { container } = render(
      <GenericCard name="Gold Card" issuer="American Express" network="Amex" color="#b8860b" />,
    );
    const card = screen.getByRole("img", { name: "Gold Card by American Express, Amex" });
    expect(card).toHaveTextContent("Gold Card");
    expect(card).toHaveTextContent("American Express");
    expect(card).toHaveTextContent("Amex");
    expect(container.querySelector("img, svg, picture")).toBeNull();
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
