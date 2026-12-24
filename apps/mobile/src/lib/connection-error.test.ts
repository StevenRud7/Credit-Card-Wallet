import { ApiError } from "@rp/api-client";

import { describeConnectionError, timeoutSignal } from "@/lib/connection-error";

describe("describeConnectionError", () => {
  it("names a timeout first", () => {
    expect(describeConnectionError(new Error("Aborted"), true, 8000)).toBe(
      "No answer within 8 seconds (a firewall or the wrong address usually causes this).",
    );
  });

  it("explains a refused connection", () => {
    expect(describeConnectionError(new TypeError("Network request failed"), false, 8000)).toMatch(
      /^Network request failed: nothing answered/,
    );
  });

  it("shows an HTTP error with its status", () => {
    const err = new ApiError(503, { title: "Service Unavailable", status: 503 } as never);
    expect(describeConnectionError(err, false, 8000)).toBe(
      "The API answered with an error (HTTP 503): Service Unavailable",
    );
  });

  it("falls back to the error's own message", () => {
    expect(describeConnectionError(new SyntaxError("Unexpected token <"), false, 8000)).toBe(
      "SyntaxError: Unexpected token <",
    );
    expect(describeConnectionError("weird", false, 8000)).toBe("weird");
  });
});

describe("timeoutSignal", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("aborts after the timeout and says so", () => {
    const t = timeoutSignal(new AbortController().signal, 8000);
    jest.advanceTimersByTime(7999);
    expect(t.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect([t.signal.aborted, t.timedOut()]).toEqual([true, true]);
  });

  it("follows the parent, and clear() stops the timer", () => {
    const parent = new AbortController();
    const t = timeoutSignal(parent.signal, 8000);
    parent.abort();
    expect([t.signal.aborted, t.timedOut()]).toEqual([true, false]);
    const done = timeoutSignal(new AbortController().signal, 8000);
    done.clear();
    jest.advanceTimersByTime(10_000);
    expect(done.signal.aborted).toBe(false);
  });
});
