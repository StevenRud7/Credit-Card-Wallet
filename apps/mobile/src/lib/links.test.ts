import { toAppHref } from "@/lib/links";

describe("toAppHref", () => {
  it("maps web routes to app routes", () => {
    expect(toAppHref("/wallet?add=1")).toBe("/add-card");
    expect(toAppHref("/wallet?tab=credits")).toBe("/cards?tab=credits");
    expect(toAppHref("/wallet/abc?tab=bonus")).toBe("/wallet/abc?tab=bonus");
    expect(toAppHref("/coverage")).toBe("/search");
    expect(toAppHref("/next")).toBe("/plan");
    expect(toAppHref("/spending")).toBe("/spending");
    expect(toAppHref("/next?tab=what-if&add=amex-gold")).toBe("/what-if?add=amex-gold");
    expect(toAppHref("/next?tab=compare&card=x")).toBe("/compare?card=x");
    expect(toAppHref("/next?tab=plan")).toBe("/plan?tab=plan");
    expect(toAppHref("/cards/amex-gold")).toBe("/card/amex-gold");
  });
});
