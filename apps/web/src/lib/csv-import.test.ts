import { describe, expect, it } from "vitest";

import {
  buildRows,
  guessMapping,
  isSensitiveHeader,
  looksLikeAccountNumber,
  matchCard,
  numberColumns,
  parseAmount,
  parseCsv,
  parseDate,
  parseKind,
  scrubNumbers,
  sensitiveColumns,
} from "@/lib/csv-import";

const CARDS = [
  { id: "a", name: "Sapphire Preferred", nickname: "Travel card" },
  { id: "b", name: "Freedom Flex", nickname: null },
];

describe("CSV import helpers", () => {
  it("parses quoted fields, doubled quotes and CRLF", () => {
    const text =
      String.fromCharCode(0xfeff) +
      'Date,Description,Amount\r\n2026-11-05,"Joe\'s ""Diner"", NYC",12.50\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["Date", "Description", "Amount"],
      ["2026-11-05", 'Joe\'s "Diner", NYC', "12.50"],
    ]);
  });

  it("reads dates in common formats and rejects impossible ones", () => {
    expect(parseDate("2026-11-05")).toBe("2026-11-05");
    expect(parseDate("11/05/2026")).toBe("2026-11-05");
    expect(parseDate("1/5/26")).toBe("2026-01-05");
    expect(parseDate("05 Nov 2026")).toBe("2026-11-05");
    expect(parseDate("Nov 5, 2026")).toBe("2026-11-05");
    expect(parseDate("02/30/2026")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });

  it("reads amounts as integer cents", () => {
    expect(parseAmount("$1,234.56")).toBe(123456);
    expect(parseAmount("-12.5")).toBe(-1250);
    expect(parseAmount("(12.50)")).toBe(-1250);
    expect(parseAmount("+3")).toBe(300);
    expect(parseAmount("12.345")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });

  it("reads a type column", () => {
    expect(parseKind("Sale")).toBe("purchase");
    expect(parseKind("Return")).toBe("refund");
    expect(parseKind("Payment")).toBe("skip");
    expect(parseKind("")).toBeNull();
  });

  it("refuses card-number columns and scrubs descriptions", () => {
    expect(isSensitiveHeader("Card Number")).toBe(true);
    expect(isSensitiveHeader("Account #")).toBe(true);
    expect(isSensitiveHeader("Last 4")).toBe(true);
    expect(isSensitiveHeader("Exp Date")).toBe(true);
    expect(isSensitiveHeader("Card")).toBe(false);
    expect(isSensitiveHeader("Expense category")).toBe(false);
    expect(looksLikeAccountNumber("4111 1111 1111 1111")).toBe(true);
    expect(looksLikeAccountNumber("XXXX1234")).toBe(true);
    expect(looksLikeAccountNumber("STARBUCKS #12345")).toBe(false);
    expect(scrubNumbers("AMAZON 4111-1111-1111-1111 SEATTLE")).toBe("AMAZON SEATTLE");
    expect(scrubNumbers("Paid ****1234 ok")).toBe("Paid ok");
  });

  it("guesses the mapping, skipping refused columns", () => {
    const header = ["Card Number", "Transaction Date", "Description", "Category", "Type", "Amount"];
    const refused = sensitiveColumns(header);
    expect([...refused]).toEqual([0]);
    expect(guessMapping(header, refused)).toEqual({
      date: 1,
      amount: 5,
      description: 2,
      category: 3,
      card: -1,
      kind: 4,
      note: -1,
    });
  });

  it("flags non-description columns holding card numbers", () => {
    const mapping = guessMapping(["Date", "Description", "Account", "Amount"], new Set());
    const body = [["2026-11-05", "Shop 4111111111111111", "4111111111111111", "5"]];
    expect([...numberColumns(body, mapping)]).toEqual([2]);
  });

  it("matches cards by nickname or a unique part of the name", () => {
    expect(matchCard("travel card", CARDS)).toBe("a");
    expect(matchCard("Freedom", CARDS)).toBe("b");
    expect(matchCard("Platinum", CARDS)).toBeNull();
  });

  it("builds normalized rows: signs, kinds, payments skipped, problems flagged", () => {
    const header = ["Date", "Description", "Type", "Amount", "Card"];
    const mapping = guessMapping(header, new Set());
    const body = [
      ["11/05/2026", "COSTCO WHSE 4111 1111 1111 1111", "Sale", "-25.00", "Freedom Flex"],
      ["11/06/2026", "Refund shop", "Return", "-5.00", ""],
      ["11/07/2026", "Payment thank you", "Payment", "100.00", ""],
      ["bad", "", "Sale", "x", "Unknown card"],
    ];
    const rows = buildRows(body, {
      mapping,
      refused: new Set(),
      purchasesNegative: true,
      cards: CARDS,
      defaultCardId: null,
    });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      line: 1,
      occurred_on: "2026-11-05",
      amount_cents: 2500,
      merchant_text: "COSTCO WHSE",
      user_card_id: "b",
      include: true,
    });
    expect(rows[1]).toMatchObject({ amount_cents: -500, user_card_id: null, include: true });
    expect(rows[2]?.line).toBe(4);
    expect(rows[2]?.include).toBe(false);
    expect(rows[2]?.problems).toEqual([
      'Unreadable date "bad"',
      "Unreadable amount",
      "No merchant or description",
      'No wallet card named "Unknown card"',
    ]);
  });
});
