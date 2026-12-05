"use client";

import { createContext } from "react";

// A step's "skip" card (owner, 2026-12-05): the stepper opens it in place of skipping,
// and it either skips on or stays. The card comes from the server as a step's nudge, so
// it reaches the stepper's state through this context, not props.
export type Nudge = { open: boolean; skip: () => void; stay: () => void };

export const SkipNudge = createContext<Nudge>({
  open: false,
  skip: () => undefined,
  stay: () => undefined,
});
