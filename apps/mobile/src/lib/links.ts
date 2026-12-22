/**
 * The shared helpers (@rp/shared) link to web routes. This maps them to the app's routes:
 *   /wallet?add=1 -> /add-card     /wallet/<id>?tab=x -> /wallet/<id>?tab=x (same)
 *   /wallet -> /cards              /coverage -> /search     /next -> /plan
 */
import type { Href } from "expo-router";

export function toAppHref(webHref: string): Href {
  const [path = "/", query = ""] = webHref.split("?");
  const params = new URLSearchParams(query);
  if (path === "/wallet" && params.get("add") === "1") return "/add-card";
  if (path === "/wallet") return query ? (`/cards?${query}` as Href) : "/cards";
  if (path === "/coverage") return "/search";
  if (path === "/next") return query ? (`/plan?${query}` as Href) : "/plan";
  return webHref;
}
