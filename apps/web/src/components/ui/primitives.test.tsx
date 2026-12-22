import { render, screen } from "@testing-library/react";
import { CreditCard } from "lucide-react";
import { describe, expect, it } from "vitest";

import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { StatTile } from "@/components/ui/stat-tile";
import { Checklist } from "@/components/ui/steps";
import { resolveTab } from "@/components/ui/url-tabs";

describe("PageHeader and Section", () => {
  it("renders one h1 and labels sections by their h2", () => {
    render(
      <>
        <PageHeader title="My cards" description="The cards you have." />
        <Section title="Credits">
          <p>body</p>
        </Section>
      </>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "My cards" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Credits" })).toHaveTextContent("body");
  });
});

describe("EmptyState", () => {
  it("shows the title, explanation and action at the requested heading level", () => {
    render(
      <EmptyState icon={CreditCard} title="Add your first card" headingLevel={3} action={<a href="/wallet">Add a card</a>}>
        Pick the cards you carry.
      </EmptyState>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Add your first card" })).toBeInTheDocument();
    expect(screen.getByText("Pick the cards you carry.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a card" })).toHaveAttribute("href", "/wallet");
  });
});

describe("StatTile", () => {
  it("says the trend in words, not only color", () => {
    render(
      <StatTile
        label="Missed"
        value="$12.00"
        trend={{ direction: "down", label: "$3 less than last month", good: true }}
      />,
    );
    expect(screen.getByText("$12.00")).toBeInTheDocument();
    expect(screen.getByText("$3 less than last month")).toBeInTheDocument();
  });
});

describe("InlineNotice", () => {
  it("announces errors only", () => {
    const { rerender } = render(<InlineNotice tone="error">Failed</InlineNotice>);
    expect(screen.getByRole("alert")).toHaveTextContent("Failed");
    rerender(<InlineNotice tone="info">Tip</InlineNotice>);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Checklist", () => {
  it("counts progress and links the next step", () => {
    render(
      <Checklist
        title="Get started"
        items={[
          { id: "a", title: "Add your cards", done: true, href: "/wallet" },
          { id: "b", title: "Log spending", done: false, href: "/spending", cta: "Log it" },
          { id: "c", title: "See your next card", done: false, href: "/next" },
        ]}
      />,
    );
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Log spending.*next step.*Log it/ })).toHaveAttribute(
      "href",
      "/spending",
    );
    // Done steps are not links.
    expect(screen.queryByRole("link", { name: /Add your cards/ })).toBeNull();
  });
});

describe("resolveTab", () => {
  it("falls back for missing or unknown values", () => {
    const values = ["overlap", "gaps"] as const;
    expect(resolveTab("gaps", values, "overlap")).toBe("gaps");
    expect(resolveTab(null, values, "overlap")).toBe("overlap");
    expect(resolveTab("nope", values, "overlap")).toBe("overlap");
  });
});
