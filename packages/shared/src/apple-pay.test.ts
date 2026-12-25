import { describe, expect, it } from "vitest";

import { applePayOption, applePayValue, billNote, paidWithApplePay } from "./apple-pay";

const CATEGORIES = [
  { slug: "dining", name: "Dining", parent: null, apple_pay_accepted: true },
  { slug: "utilities", name: "Utilities", parent: null, apple_pay_accepted: false },
  { slug: "water", name: "Water", parent: "utilities", apple_pay_accepted: true },
];
const apple = { apple_pay_rules: true, pays_with_apple_pay: true };
const applePhysical = { apple_pay_rules: true, pays_with_apple_pay: false };
const gold = { apple_pay_rules: false, pays_with_apple_pay: true };

describe("applePayOption", () => {
  it("asks only for cards with Apple Pay rates", () => {
    expect(applePayOption(gold, "dining", CATEGORIES)).toEqual({ kind: "none" });
    expect(applePayOption(undefined, "dining", CATEGORIES)).toEqual({ kind: "none" });
    expect(applePayOption(apple, "dining", CATEGORIES)).toEqual({
      kind: "choose",
      cardDefault: true,
    });
    expect(applePayOption(apple, "", CATEGORIES)).toMatchObject({ kind: "choose" });
  });

  it("never asks on bills, including a bill category's children", () => {
    const bill = applePayOption(apple, "water", CATEGORIES);
    expect(bill).toEqual({ kind: "bill", category: "Utilities" });
    expect(bill.kind === "bill" && billNote(bill)).toBe(
      "Utilities earn this card's regular rate: bills usually can't be paid with Apple Pay.",
    );
  });
});

describe("the switch and the request", () => {
  it("shows the card's setting until the user picks, and sends only a real pick", () => {
    const option = applePayOption(applePhysical, "dining", CATEGORIES);
    expect([applePayValue(option, null), paidWithApplePay(option, null)]).toEqual([false, null]);
    expect([applePayValue(option, true), paidWithApplePay(option, true)]).toEqual([true, true]);
    const bill = applePayOption(apple, "utilities", CATEGORIES);
    expect([applePayValue(bill, true), paidWithApplePay(bill, true)]).toEqual([false, null]);
  });
});
