import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

// The phone's Reduce Motion, followed as it changes: Reels and Profile's skeleton
// (owner, 2026-12-03) hold still when it's on.
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (live) setReduced(on);
      })
      .catch((error: unknown) => {
        console.warn("reduce motion: not read", error);
      });
    const changed = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      live = false;
      changed.remove();
    };
  }, []);
  return reduced;
}
