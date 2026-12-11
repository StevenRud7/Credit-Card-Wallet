#!/usr/bin/env node
// Cross-platform wrapper around `docker compose` for infra/docker-compose.yml.
// Usage:
//   node scripts/compose.mjs up            start services and wait until healthy
//   node scripts/compose.mjs down          stop services (data is kept)
//   node scripts/compose.mjs reset --yes   DESTRUCTIVE: delete volumes, then start fresh
//   node scripts/compose.mjs ps|logs ...   passthrough
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = join(root, "infra", "docker-compose.yml");
const envFile = join(root, ".env");

const base = ["compose", "-f", composeFile];
if (existsSync(envFile)) base.push("--env-file", envFile);

const run = (args) => {
  const result = spawnSync("docker", [...base, ...args], { stdio: "inherit", cwd: root });
  if (result.error) {
    console.error(`Failed to run docker: ${result.error.message}. Is Docker Desktop running?`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const [command = "up", ...rest] = process.argv.slice(2);

switch (command) {
  case "up":
    run(["up", "-d", "--wait", ...rest]);
    console.log("\nServices are healthy. Mailpit UI: http://localhost:8025");
    break;
  case "down":
    run(["down", ...rest]);
    break;
  case "reset":
    if (!rest.includes("--yes")) {
      console.error(
        "db:reset DELETES all local Postgres, Redis and Mailpit data (docker volumes).\n" +
          "Re-run with --yes to confirm:  pnpm db:reset --yes",
      );
      process.exit(1);
    }
    run(["down", "--volumes"]);
    run(["up", "-d", "--wait"]);
    console.log("\nFresh services are up. Run `pnpm db:migrate` next.");
    break;
  default:
    run([command, ...rest]);
}
