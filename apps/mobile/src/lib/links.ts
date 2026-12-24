/**
 * The shared helpers (@rp/shared) link to web routes. This maps them to the app's routes:
 *   /wallet?add=1 -> /add-card     /wallet/<id>?tab=x -> /wallet/<id>?tab=x (same)
 *   /wallet -> /cards              /coverage -> /search     /next -> /plan
 *   /next?tab=compare|what-if&... -> /compare|/what-if?...      /cards/<slug> -> /card/<slug>
 */
import type { Href } from "expo-router";

/**
 * A route assembled at run time (with a query string). Generated typed routes (written by
 * `expo start`) can't check these, and without them `Href` is a plain string, so the cast
 * is needed in one mode and redundant in the other. Narrow once, here (eslint.config.js).
 */
export function routeHref(path: string): Href {
  return path as Href;
}

export function toAppHref(webHref: string): Href {
  const [path = "/", query = ""] = webHref.split("?");
  const params = new URLSearchParams(query);
  if (path === "/wallet" && params.get("add") === "1") return "/add-card";
  if (path === "/wallet") return query ? routeHref(`/cards?${query}`) : "/cards";
  if (path === "/coverage") return "/search";
  if (path === "/next") {
    const tab = params.get("tab");
    if (tab === "compare" || tab === "what-if") {
      params.delete("tab");
      const rest = params.toString();
      return routeHref(rest ? `/${tab}?${rest}` : `/${tab}`);
    }
    return query ? routeHref(`/plan?${query}`) : "/plan";
  }
  if (path.startsWith("/cards/")) return routeHref(`/card/${path.slice("/cards/".length)}`);
  return routeHref(webHref);
}
