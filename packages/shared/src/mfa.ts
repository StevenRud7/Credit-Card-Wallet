/** Helpers for two-factor sign-in screens. Secrets and codes never leave the page. */

/** "JBSWY3DPEHPK3PXP..." -> "JBSW Y3DP EHPK 3PXP ..." for typing by hand. */
export function groupSecret(secret: string): string {
  return (secret.replace(/\s+/g, "").match(/.{1,4}/g) ?? []).join(" ");
}

/** Strip spaces and dashes people type ("123 456"). */
export function normalizeCode(code: string): string {
  return code.replace(/[\s-]+/g, "");
}

/** A 6-digit authenticator code. */
export function isTotpCode(code: string): boolean {
  return /^\d{6}$/.test(normalizeCode(code));
}

/** A recovery code: 16 letters/digits (2-7), with or without dashes. */
export function isRecoveryCode(code: string): boolean {
  return /^[a-z2-7]{16}$/i.test(normalizeCode(code));
}

/** What the code field accepts: an app code or a recovery code. */
export function isAnyCode(code: string): boolean {
  return isTotpCode(code) || isRecoveryCode(code);
}

/** Plain-text file content for saving recovery codes. */
export function recoveryCodesText(codes: readonly string[], when: Date = new Date()): string {
  return [
    "Rewards Planner recovery codes",
    `Created ${when.toISOString().slice(0, 10)}. Each code works once.`,
    "",
    ...codes,
    "",
  ].join("\n");
}
