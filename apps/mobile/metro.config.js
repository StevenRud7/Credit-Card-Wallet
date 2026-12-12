// Metro config. Expo's defaults already handle pnpm monorepos (watch folders, resolution).
const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const repoRoot = path.resolve(__dirname, "..", "..");

// Expo only reads .env files in apps/mobile. Load EXPO_PUBLIC_* values from the monorepo's
// root .env (the single source of config) unless they are already set in the environment.
function loadRootPublicEnv() {
  const file = path.join(repoRoot, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*(EXPO_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadRootPublicEnv();

module.exports = getDefaultConfig(__dirname);
