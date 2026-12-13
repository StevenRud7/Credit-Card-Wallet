import { describe, expect, it } from "vitest";

import {
  codingReportSchema,
  dataReportSchema,
  isWebLink,
  looksLikeCardNumber,
  orNull,
  reviewText,
  statusLabel,
  unreadLabel,
} from "@/lib/reports";
import {
  groupSecret,
  isAnyCode,
  isRecoveryCode,
  isTotpCode,
  normalizeCode,
  recoveryCodesText,
} from "@/lib/mfa";

describe("isWebLink", () => {
  it("accepts http(s) links and empty input", () => {
    expect(isWebLink("")).toBe(true);
    expect(isWebLink("https://example.com/card")).toBe(true);
    expect(isWebLink(" http://example.com ")).toBe(true);
  });
  it("rejects other schemes, credentials, spaces and bare hosts", () => {
    for (const bad of [
      "javascript:alert(1)",
      "ftp://example.com",
      "https://user:pass@example.com",
      "https://exa mple.com",
      "example.com",
      "data:text/html,hi",
    ]) {
      expect(isWebLink(bad), bad).toBe(false);
    }
  });
});

describe("looksLikeCardNumber", () => {
  it("flags 12-19 digit runs, with or without separators", () => {
    expect(looksLikeCardNumber("4111 1111 1111 1111")).toBe(true);
    expect(looksLikeCardNumber("4111-1111-1111-1111")).toBe(true);
    expect(looksLikeCardNumber("fee is $95 since 2026")).toBe(false);
  });
});

describe("report schemas", () => {
  it("requires a message and a valid link", () => {
    const ok = dataReportSchema.safeParse({
      field: "annual fee",
      message: " Fee went up ",
      suggested_value: "$95",
      source_url: "https://example.com",
    });
    expect(ok.success && ok.data.message).toBe("Fee went up");
    const bad = dataReportSchema.safeParse({
      field: "",
      message: "  ",
      suggested_value: "4111111111111111",
      source_url: "javascript:x",
    });
    expect(bad.success).toBe(false);
    const paths = bad.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["message", "suggested_value", "source_url"]));
  });

  it("checks the coding report rate", () => {
    const base = {
      merchant_slug: "costco",
      user_card_id: "id",
      observed_category: "dining",
      occurred_on: "",
      note: "",
    };
    expect(codingReportSchema.safeParse({ ...base, observed_multiplier: "1.5" }).success).toBe(
      true,
    );
    expect(codingReportSchema.safeParse({ ...base, observed_multiplier: "" }).success).toBe(true);
    expect(codingReportSchema.safeParse({ ...base, observed_multiplier: "x" }).success).toBe(false);
  });

  it("orNull turns blanks into null", () => {
    expect(orNull("  ")).toBeNull();
    expect(orNull(" a ")).toBe("a");
  });
});

describe("labels", () => {
  it("names statuses per report kind", () => {
    expect(statusLabel("data", "accepted")).toBe("Resolved");
    expect(statusLabel("data", "rejected")).toBe("Dismissed");
    expect(statusLabel("merchant", "accepted")).toBe("Accepted");
    expect(statusLabel("merchant", "open")).toBe("Open");
  });

  it("describes review staleness", () => {
    const fmt = (iso: string) => `<${iso}>`;
    expect(
      reviewText(
        { stale: true, days_overdue: 3, due_on: "2026-12-10", data_status: "verified" },
        fmt,
      ),
    ).toBe("3 days overdue");
    expect(
      reviewText(
        { stale: true, days_overdue: 1, due_on: "2026-12-12", data_status: "verified" },
        fmt,
      ),
    ).toBe("1 day overdue");
    expect(
      reviewText(
        { stale: false, days_overdue: 0, due_on: "2027-01-01", data_status: "verified" },
        fmt,
      ),
    ).toBe("Due <2027-01-01>");
    expect(
      reviewText({ stale: false, days_overdue: 0, due_on: null, data_status: "draft" }, fmt),
    ).toBe("Not verified");
  });

  it("caps the unread label", () => {
    expect(unreadLabel(3)).toBe("3");
    expect(unreadLabel(120)).toBe("99+");
  });
});

describe("mfa helpers", () => {
  it("groups the manual key", () => {
    expect(groupSecret("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });
  it("recognizes app codes and recovery codes", () => {
    expect(normalizeCode(" 123 456 ")).toBe("123456");
    expect(isTotpCode("123 456")).toBe(true);
    expect(isTotpCode("12345")).toBe(false);
    expect(isRecoveryCode("abcd-efgh-ijkl-mn23")).toBe(true);
    expect(isRecoveryCode("abcd-efgh-ijkl-mn19")).toBe(false);
    expect(isAnyCode("ABCD EFGH IJKL MN23")).toBe(true);
    expect(isAnyCode("hello")).toBe(false);
  });
  it("writes a recovery codes file", () => {
    const text = recoveryCodesText(["aaaa-bbbb-cccc-dddd"], new Date("2026-12-13T10:00:00Z"));
    expect(text).toContain("Created 2026-12-13");
    expect(text).toContain("aaaa-bbbb-cccc-dddd");
  });
});
