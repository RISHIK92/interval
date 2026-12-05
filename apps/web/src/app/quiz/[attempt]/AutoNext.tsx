"use client";

import { useEffect, useState } from "react";

// A sprint's answer shows for a glimpse, then the next question opens on its own (owner,
// 2026-12-05). Opening "Report a problem" (or the exit dialog) holds it, so a report can
// still be written; the Next question link stays for a page without script. The bar
// shows the glimpse running out.
export function AutoNext({ href, ms }: { href: string; ms: number }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    // Anything opening holds it: the report's <details>, or the Close button's
    // "Exit the sprint?" popover, which moving on would dismiss mid-decision.
    const hold = (event: Event) => {
      const opened =
        event.target instanceof HTMLDetailsElement
          ? event.target.open
          : "newState" in event && event.newState === "open";
      if (opened) setHeld(true);
    };
    // toggle doesn't bubble; captured, it is seen from anywhere on the page.
    document.addEventListener("toggle", hold, true);
    return () => {
      document.removeEventListener("toggle", hold, true);
    };
  }, []);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => {
      window.location.assign(href);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [held, href, ms]);
  if (held) return null;
  return (
    <div
      aria-hidden="true"
      className="h-1 overflow-hidden rounded-full bg-track lg:mx-auto lg:w-full lg:max-w-[32rem]"
    >
      <div
        className="h-full origin-left rounded-full bg-ink-muted motion-safe:animate-glimpse"
        style={{ animationDuration: `${String(ms)}ms` }}
      />
    </div>
  );
}
