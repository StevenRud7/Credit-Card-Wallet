import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useDebouncedValue } from "@/lib/use-debounced-value";

describe("useDebouncedValue", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("settles only after the value stops changing", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 300), {
      initialProps: { v: 1 },
    });
    rerender({ v: 2 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender({ v: 3 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current).toBe(3);
  });
});
