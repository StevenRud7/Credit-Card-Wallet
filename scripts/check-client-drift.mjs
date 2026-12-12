#!/usr/bin/env node
// Fails if the committed OpenAPI schema / generated client types are out of date.
// Regenerates both (`pnpm gen:client`), then asks git whether anything changed.
// Usage: pnpm gen:client:check   (also run in CI)
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATED = ["packages/api-client/openapi.json", "packages/api-client/src/generated"];

const run = (cmd, args) => {
  const result = spawnSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout + result.stderr);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
};

run("pnpm", ["gen:client"]);
// Working tree vs. index (staged or committed), plus generated files git doesn't know about.
const modified = run("git", ["diff", "--name-only", "--", ...GENERATED]).trim();
const untracked = run("git", [
  "ls-files",
  "--others",
  "--exclude-standard",
  "--",
  ...GENERATED,
]).trim();
const changed = [modified, untracked].filter(Boolean).join("\n");

if (changed) {
  console.error(
    "Generated API client is out of date. Run `pnpm gen:client` and commit the result:\n" + changed,
  );
  process.exit(1);
}
console.log("Generated API client is up to date.");
