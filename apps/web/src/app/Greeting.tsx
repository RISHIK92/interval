"use client";

import { useSyncExternalStore } from "react";
import { greeting } from "./greetings";

const noChanges = () => () => undefined;

// The part of day is the reader's, so the line is picked on the device; the server
// sends a plain hello (ADR-0019).
export function Greeting({
  firstName,
  continuing,
}: {
  firstName: string | null;
  continuing: string | null;
}) {
  const line = useSyncExternalStore(
    noChanges,
    () => {
      const now = new Date();
      const day = `${String(now.getFullYear())}-${String(now.getMonth() + 1)}-${String(now.getDate())}`;
      return greeting(
        {
          hour: now.getHours(),
          weekday: now.getDay(),
          firstName,
          continuing,
        },
        day,
      );
    },
    () => (firstName === null ? "Hey there." : `Hey, ${firstName}.`),
  );
  return (
    // Owner's design (2026-11-29): Home's heading is larger than other pages'.
    <h1 className="text-display lg:mt-1 lg:text-[44px] lg:leading-[1.05] lg:tracking-[-0.035em]">
      {line}
    </h1>
  );
}
