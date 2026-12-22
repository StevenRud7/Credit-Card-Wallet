import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

const isReduceTransparencyEnabled = () => AccessibilityInfo.isReduceTransparencyEnabled();
const isReduceMotionEnabled = () => AccessibilityInfo.isReduceMotionEnabled();

function useA11ySetting(
  read: () => Promise<boolean>,
  event: "reduceTransparencyChanged" | "reduceMotionChanged",
): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void read().then((value) => {
      if (live) setOn(value);
    });
    const sub = AccessibilityInfo.addEventListener(event, setOn);
    return () => {
      live = false;
      sub.remove();
    };
  }, [read, event]);
  return on;
}

/** Settings > Accessibility > Display & Text Size > Reduce Transparency. */
export function useReduceTransparency(): boolean {
  return useA11ySetting(isReduceTransparencyEnabled, "reduceTransparencyChanged");
}

/** Settings > Accessibility > Motion > Reduce Motion. */
export function useReduceMotion(): boolean {
  return useA11ySetting(isReduceMotionEnabled, "reduceMotionChanged");
}
