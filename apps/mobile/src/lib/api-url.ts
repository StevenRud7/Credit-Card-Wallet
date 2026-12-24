/**
 * Which API address the app talks to.
 *
 * In development the phone already reached the computer once: Expo Go loaded the bundle from
 * Metro at `hostUri` (e.g. "192.168.1.20:8081"). That host is the one address we know the
 * phone can route to, so a local API URL (localhost or a private-network IP) is re-pointed
 * at it, keeping its port. This avoids a classic failure: `ipconfig` lists several adapters
 * (Wi-Fi, Hyper-V, WSL, VPN) and the one in .env isn't reachable from the phone, so every
 * request hangs and the app shows a blank screen.
 *
 * A public API URL (a real hostname) is always used as given, as is everything in
 * production. Tunnels (`expo start --tunnel`, an *.exp.direct host) can't reach port 8000,
 * so they keep the configured URL too.
 */
const DEFAULT_URL = "http://localhost:8000";

function isLocalHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local")) return true;
  const parts = h.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a = -1, b = -1] = parts;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function resolveApiUrl(options: {
  envUrl: string | undefined;
  hostUri: string | undefined;
  dev: boolean;
}): string {
  const configured = options.envUrl?.trim() ? options.envUrl.trim() : DEFAULT_URL;
  if (!options.dev || !options.hostUri) return configured;
  const metroHost = options.hostUri.split(":")[0] ?? "";
  if (!isLocalHost(metroHost)) return configured;
  // A regex, not `URL`: React Native's URL support is partial.
  const match = /^(https?):\/\/([^/:]+)(?::(\d+))?/i.exec(configured);
  if (!match?.[1] || !match[2] || !isLocalHost(match[2])) return configured;
  return `${match[1]}://${metroHost}:${match[3] ?? "8000"}`;
}
