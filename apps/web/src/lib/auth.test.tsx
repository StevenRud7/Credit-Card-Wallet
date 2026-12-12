import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Field } from "@/components/auth-forms";
import { readCookie } from "@/lib/api";
import { formText, parseForm, registerSchema } from "@/lib/auth";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("auth helpers", () => {
  it("reads the CSRF cookie but nothing else", () => {
    const cookies = "theme=dark; rp_csrf=abc%2D123; other=1";
    expect(readCookie("rp_csrf", cookies)).toBe("abc-123");
    expect(readCookie("rp_session", cookies)).toBeUndefined();
  });

  it("validates registration with per-field messages", () => {
    const bad = parseForm(
      registerSchema,
      form({ display_name: " ", email: "nope", password: "short", confirm: "other" }),
    );
    expect(bad.errors).toMatchObject({
      display_name: "Enter a name.",
      email: "Enter a valid email address.",
      password: "Use at least 12 characters.",
    });

    const mismatch = parseForm(
      registerSchema,
      form({
        display_name: "Ada",
        email: "ada@example.com",
        password: "a long enough passphrase",
        confirm: "a different passphrase!!",
      }),
    );
    expect(mismatch.errors?.confirm).toBe("Passwords don't match.");

    const ok = parseForm(
      registerSchema,
      form({
        display_name: " Ada ",
        email: "ada@example.com",
        password: "a long enough passphrase",
        confirm: "a long enough passphrase",
      }),
    );
    expect(ok.data?.display_name).toBe("Ada");
  });

  it("reads text fields only", () => {
    const data = form({ name: "Ada" });
    data.set("file", new Blob(["x"]), "x.txt");
    expect(formText(data, "name")).toBe("Ada");
    expect(formText(data, "file")).toBe("");
    expect(formText(data, "missing")).toBe("");
  });

  it("links labels, hints and errors to the input", () => {
    render(<Field name="email" label="Email" hint="We never share it." error="Required." />);
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Required. We never share it.");
  });
});
