/**
 * Why the launch check couldn't reach the API, in a short line for the "Can't reach the
 * server" screen (dev builds) and the Expo terminal. Without it every failure looks the
 * same: a refused connection, a timeout, an HTTP error and a blocked request all read as
 * "can't reach the server".
 */
import { ApiError } from "@rp/api-client";

export function describeConnectionError(error: unknown, timedOut: boolean, timeoutMs: number) {
  if (timedOut) {
    return `No answer within ${String(Math.round(timeoutMs / 1000))} seconds (a firewall or the wrong address usually causes this).`;
  }
  if (error instanceof ApiError) {
    return `The API answered with an error (HTTP ${String(error.status)}): ${error.message}`;
  }
  if (error instanceof Error) {
    if (error.message === "Network request failed") {
      return "Network request failed: nothing answered at that address (is the API running with dev:api:lan?).";
    }
    return error.message ? `${error.name}: ${error.message}` : error.name;
  }
  return String(error);
}

/**
 * An abort signal that fires after `ms`, or when `parent` aborts. `timedOut()` says which,
 * and `clear()` stops the timer once the request has finished.
 */
export function timeoutSignal(parent: AbortSignal, ms: number) {
  const controller = new AbortController();
  let fired = false;
  const timer = setTimeout(() => {
    fired = true;
    controller.abort();
  }, ms);
  const clear = () => {
    clearTimeout(timer);
  };
  const onParentAbort = () => {
    clear();
    controller.abort();
  };
  if (parent.aborted) onParentAbort();
  else parent.addEventListener("abort", onParentAbort);
  return { signal: controller.signal, timedOut: () => fired, clear };
}
