"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { AiBox } from "../ui/AiBox";
import { SkipNudge } from "./SkipNudge";

// Skipping GitHub in onboarding (owner, 2026-12-05: "a crazy animated card … showing the
// actual benefits"): what connecting adds, shown before the skip happens. Every claim is
// what the product does (§5H): the feed ranks the stack's concepts higher
// (ranking/rank.py), a card can carry an AI note for the user's project, and its reason
// names the repository (feed/reasons.py). Skip anyway always skips; reaching for it
// shakes the card and pleads once more, but never moves focus or the button.
const PLEAS = [
  "Disconnect any time in settings, and what it read is deleted.",
  "Your feed would follow the stack you really use.",
  "You pick which repositories it sees.",
];

const BENEFITS = [
  {
    title: "Your stack, ranked up",
    body: "Articles on what's in your package.json, requirements.txt, pyproject.toml and go.mod rank higher.",
    tone: "databases",
  },
  {
    title: "Notes for your projects",
    body: "A short AI note says how a piece applies to your repository.",
    tone: "software-design",
  },
  {
    title: "Reasons that name your repo",
    body: "A card says which of your repositories it was picked for.",
    tone: "distributed-systems",
  },
] as const;

const SHAKE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-4px)" },
  { transform: "translateX(3px)" },
  { transform: "translateX(-1px)" },
  { transform: "translateX(0)" },
];

// The page behind the card while Connect is reached for: contribution squares rising
// up the screen, a graph lighting up. Fixed to the viewport, behind the card, under no
// pointer; places and timings fixed so every render agrees. Hidden with reduced motion.
const LIGHTS = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  delay: (i * 173) % 1800,
  size: 10 + ((i * 7) % 4) * 5,
  shade: [
    "var(--go)",
    "var(--databases-top)",
    "var(--databases-left)",
    "var(--databases-right)",
  ][i % 4],
}));

function Lights() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden motion-reduce:hidden"
    >
      {LIGHTS.map((l, i) => (
        <span
          key={i}
          className="absolute top-full rounded-[4px] motion-safe:animate-rise"
          style={{
            left: `${String(l.left)}%`,
            width: l.size,
            height: l.size,
            background: l.shade,
            animationDelay: `${String(l.delay)}ms`,
          }}
        />
      ))}
    </div>
  );
}

export function GitHubNudge({
  href,
  action,
}: {
  href: string;
  action: string;
}) {
  const { open, skip, stay } = useContext(SkipNudge);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  // tempted: the pointer or focus is on Skip anyway. plea: the line shown, -1 before the
  // first reach.
  const [tempted, setTempted] = useState(false);
  const [plea, setPlea] = useState(-1);
  // keen: the pointer or focus is on Connect; the card cheers and the page lights up.
  const [keen, setKeen] = useState(false);
  useEffect(() => {
    const el = dialog.current;
    if (el === null) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  const tempt = () => {
    // A click fires focus after mouseenter; one reach shakes once (owner, 2026-12-05:
    // less shaking).
    if (tempted) return;
    setTempted(true);
    // Played through the Web Animations API, so it restarts on every reach without
    // remounting the card (and its live region). jsdom has no animate.
    const el = card.current;
    if (
      el !== null &&
      typeof el.animate === "function" &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.animate(SHAKE, { duration: 360, easing: "ease-out" });
    }
    setPlea((n) => (n + 1) % PLEAS.length);
  };
  const relent = () => {
    setTempted(false);
  };
  return (
    <dialog
      ref={dialog}
      aria-labelledby="github-nudge-title"
      onCancel={(event) => {
        event.preventDefault();
        setTempted(false);
        setKeen(false);
        stay();
      }}
      onClose={() => {
        setTempted(false);
        setKeen(false);
        if (open) stay();
      }}
      data-keen={keen ? "" : undefined}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] overflow-visible bg-transparent p-0 text-ink backdrop:bg-black/70"
    >
      {keen ? <Lights /> : null}
      <div
        ref={card}
        className="relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-[28px] border-2 border-hairline bg-card p-5 sm:p-7 motion-safe:animate-nudge-in motion-safe:transition-shadow motion-safe:duration-300"
        // The title sticker's solid edge, under the whole card (owner, 2026-12-05);
        // green while Connect is reached for.
        style={{
          boxShadow: `0 8px 0 ${keen ? "var(--go)" : "var(--software-design-left)"}`,
        }}
      >
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className={`shrink-0 motion-safe:transition-transform motion-safe:duration-300 ${tempted ? "scale-90 -rotate-12" : keen ? "-translate-y-1.5 scale-110 rotate-6" : ""}`}
          >
            <span
              className={`flex size-14 items-center justify-center rounded-2xl motion-safe:transition-colors motion-safe:duration-300 motion-safe:animate-play-bob ${keen ? "bg-go text-page" : "bg-ink text-page"}`}
            >
              <svg viewBox="0 0 24 24" className="size-8" fill="currentColor">
                <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .5Z" />
              </svg>
            </span>
          </span>
          <div>
            <h2
              id="github-nudge-title"
              className="text-[26px] leading-tight font-extrabold tracking-[-0.03em]"
            >
              Wait, you&apos;re missing{" "}
              <span
                className={`inline-block rounded-lg motion-safe:transition-transform motion-safe:duration-300 ${keen ? "rotate-3 scale-110" : "-rotate-2"} bg-(--software-design-tint) px-2 text-(--software-design-line)`}
                style={{ boxShadow: "0 4px 0 var(--software-design-left)" }}
              >
                a lot
              </span>
            </h2>
            <p className="mt-1 text-ink-soft">
              Here&apos;s what GitHub adds to your feed.
            </p>
          </div>
        </div>

        {/* An example card, the way a connected feed shows one. */}
        <div
          className={`mt-5 rounded-2xl border bg-page p-4 motion-safe:transition-[filter,opacity,transform,border-color] motion-safe:duration-300 ${tempted ? "border-hairline opacity-60 grayscale" : keen ? "-translate-y-1 border-go" : "border-hairline"}`}
        >
          <p className="text-xs font-bold tracking-wide text-ink-muted uppercase">
            Example
          </p>
          <p className="mt-1 font-bold">Connection pooling, explained</p>
          {/* Tempted, the note blurs in place under a line saying it's lost. Its size
              never changes: a card that shrank would slide Skip anyway out from under
              the pointer, which untempts it, which grows it back, round and round. */}
          <div className="relative pt-2 text-sm">
            <div
              inert={tempted}
              className={`motion-safe:transition-[filter,opacity] motion-safe:duration-300 ${tempted ? "opacity-30 blur-[2px]" : ""}`}
            >
              <AiBox>
                <span className="font-semibold">
                  For your project shop-api:
                </span>{" "}
                it talks to Postgres through pg, so the pool&apos;s size sets
                how many requests it serves at once.
              </AiBox>
            </div>
            {tempted ? (
              <p className="absolute inset-x-0 top-2 bottom-0 flex items-center justify-center px-3 text-center font-bold text-ink motion-safe:animate-fade-in">
                Without GitHub, this note never shows up.
              </p>
            ) : null}
          </div>
        </div>

        <ul className="mt-5 flex flex-col gap-3">
          {BENEFITS.map((b, i) => (
            <li
              key={b.title}
              style={{ animationDelay: `${String(150 + i * 110)}ms` }}
              className="flex items-start gap-3 motion-safe:animate-step-in"
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl text-sm font-black motion-safe:transition-transform motion-safe:duration-300 ${keen ? "-translate-y-0.5 scale-115 -rotate-6" : ""}`}
                style={{
                  transitionDelay: keen ? `${String(i * 80)}ms` : "0ms",
                  background: `var(--${b.tone}-tint)`,
                  color: `var(--${b.tone}-line)`,
                  boxShadow: `0 3px 0 var(--${b.tone}-left)`,
                }}
              >
                {String(i + 1)}
              </span>
              <span>
                <span className="block font-bold">{b.title}</span>
                <span className="block text-sm text-ink-soft">{b.body}</span>
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-4 text-center text-sm text-ink-muted">
          It reads repository names, descriptions and dependencies. Never your
          code.
        </p>

        <p
          aria-live="polite"
          className="mt-2 min-h-12 text-center font-semibold sm:min-h-6"
        >
          {plea < 0 ? "" : PLEAS[plea]}
        </p>

        <div className="mt-3 flex flex-col items-center gap-3">
          <div className="relative">
            <a
              href={href}
              onMouseEnter={() => {
                setKeen(true);
              }}
              onMouseLeave={() => {
                setKeen(false);
              }}
              onFocus={() => {
                setKeen(true);
              }}
              onBlur={() => {
                setKeen(false);
              }}
              className={`relative inline-flex h-14 items-center gap-2.5 rounded-full border border-[color:light-dark(transparent,var(--hairline-strong))] bg-[color:light-dark(var(--ink),#000)] px-8 text-[17px] font-bold text-[color:light-dark(var(--page),#fff)] motion-safe:transition-transform motion-safe:duration-300 motion-safe:hover:-translate-y-0.5 ${tempted ? "scale-110" : ""}`}
            >
              {tempted ? (
                <span
                  aria-hidden="true"
                  className="absolute -inset-1 rounded-full ring-4 ring-go motion-safe:animate-glow"
                />
              ) : null}
              {action}
            </a>
            {tempted ? (
              <span
                aria-hidden="true"
                className="absolute top-1/2 left-full ml-3 hidden -translate-y-1/2 rotate-3 rounded-lg bg-go px-2 py-1 text-sm font-black whitespace-nowrap text-page sm:block motion-safe:animate-play-nudge"
                style={{ ["--play-nudge" as string]: "-6px" }}
              >
                ← this one!
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              // Closed before the card unmounts, so the browser hands focus back to
              // the stepper's button instead of dropping it on the page.
              dialog.current?.close();
              skip();
            }}
            onMouseEnter={tempt}
            onMouseLeave={relent}
            onFocus={tempt}
            onBlur={relent}
            className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted underline-offset-4 hover:underline"
          >
            Skip anyway
          </button>
        </div>
      </div>
    </dialog>
  );
}
