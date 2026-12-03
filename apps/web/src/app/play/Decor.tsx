// The Play page's arcade decoration (owner, 2026-12-03: "fun and crazy playable with
// animations"). Purely decorative, so hidden from screen readers; every motion is
// motion-safe, so reduced motion leaves the shapes still.

// Confetti flecks in the topic colors, each bobbing on its own beat.
const FLECKS = [
  "top-[14%] left-[8%] h-2.5 w-1.5 rotate-12 bg-(--review-left) [animation-delay:-1s]",
  "top-[22%] right-[30%] size-2 rounded-full bg-(--databases-left) [animation-delay:-3s]",
  "bottom-[18%] left-[24%] h-1.5 w-2.5 -rotate-12 bg-(--system-design-left) [animation-delay:-2s]",
  "bottom-[26%] right-[12%] h-2.5 w-1.5 rotate-45 bg-(--distributed-systems-left) [animation-delay:-4s]",
  "top-[58%] left-[52%] size-1.5 rounded-full bg-live [animation-delay:-5s]",
];

export function Confetti() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {FLECKS.map((fleck) => (
        <span
          key={fleck}
          className={`absolute rounded-[2px] opacity-70 motion-safe:animate-play-bob ${fleck}`}
        />
      ))}
    </span>
  );
}

// A live 1v1 is on: a red dot with a ping ring.
export function LiveDot() {
  return (
    <span aria-hidden="true" className="relative flex size-2 shrink-0">
      <span className="absolute inset-0 rounded-full bg-live motion-safe:animate-ping" />
      <span className="relative size-2 rounded-full bg-live" />
    </span>
  );
}

export function LiveBadge({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-[11px] leading-none font-bold tracking-[0.08em] text-wrong shadow-card ${className}`}
    >
      <LiveDot />
      LIVE
    </span>
  );
}
