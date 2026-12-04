import type { ReactNode } from "react";
import type { Difficulty, Topic } from "@interval/db";
import { LEVEL_NAMES, TOPIC_NAMES } from "../server/choice-names";
import type { FeedCard } from "../server/ports";
import { AiBox } from "./ui/AiBox";
import { Card } from "./ui/Card";

// A feed card (design screen 2, ADR-0019): every card has the hero's shape, one at a
// time in Home's sideways row, with its topic's picture when the source names one.
// Deep links to the publisher, never copies (§3.2). A `read` link to the browser
// carries data-item so the return prompt can ask about it; one into
// the in-app reader (ADR-0018) stays in this tab and asks on close.
// The web design's pill carries a play mark; phones keep the plain pill.
const PLAY = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="hidden size-3.5 lg:block"
  >
    <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
  </svg>
);

// The cover's ground: the topic's colours, or a neutral one when the source names none.
// The deck's tab for the card shows the same (owner's deck design, 2026-11-29).
const coverOf = (topic: Topic | null): string =>
  topic === null
    ? "linear-gradient(135deg, #3f3f46, #18181b)"
    : `linear-gradient(135deg, var(--${topic}-left), var(--${topic}-right))`;

export function FeedCardLayout({
  title,
  attribution,
  length,
  state,
  reasons,
  projectNote = null,
  read,
  topic,
  difficulty = null,
  controls,
  yourNote = null,
}: {
  title: string;
  attribution: string;
  length: string;
  // ADR-0058: "Continue reading" or "Completed"; null for an unread article, which
  // shows no chip (owner, 2026-11-30).
  state: string | null;
  reasons: FeedCard["reasons"];
  projectNote?: FeedCard["projectNote"];
  read: {
    href: string;
    label: string;
    item: string;
    inApp: boolean;
  };
  topic: Topic | null;
  // ADR-0027: small labels beside the length.
  difficulty?: Difficulty | null;
  controls: ReactNode;
  // P2-W7-S04: the user's own note on this article (Q-P2-01).
  yourNote?: string | null;
}) {
  // Owner, 2026-12-04: black with white text in the dark theme too (an edge keeps it off
  // the dark card); light-dark follows the device or the chosen theme.
  const className =
    "inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-[color:light-dark(transparent,var(--hairline-strong))] bg-[color:light-dark(var(--ink),#000)] px-4 py-2.5 font-semibold whitespace-nowrap text-[color:light-dark(var(--page),#fff)] lg:h-[50px] lg:px-5 lg:basis-45 lg:py-0 lg:text-base";
  const readLink = read.inApp ? (
    <a href={read.href} data-read-item={read.item} className={className}>
      {PLAY}
      {read.label}
    </a>
  ) : (
    <a
      href={read.href}
      data-item={read.item}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {PLAY}
      {read.label}
    </a>
  );
  const labels = [
    difficulty === null ? null : LEVEL_NAMES[difficulty],
    topic === null ? null : TOPIC_NAMES[topic],
  ].filter((label) => label !== null);
  return (
    // Owner (2026-11-29): a compact reading ticket, centred in its slot like the review
    // and path cards. The cover is the ticket, a perforated line tears it from the
    // stub, and the stub's facts are chips. What a screen reader hears, and in what
    // order, is unchanged. Owner's deck design (2026-11-29): the ticket on every screen,
    // a card in the deck; phones keep the shorter cover (owner, 2026-11-29), wide
    // screens the design's taller one.
    <article className="flex h-full items-center justify-center">
      <Card className="relative flex w-full max-w-[620px] flex-col">
        {/* The cover: the source and the title, large, on the topic's colours (a
          neutral ground when the source names none), over a dot grid. Its top padding
          clears the state chip, so a wrapped title never runs under it. */}
        <div
          className="relative flex min-h-32 flex-col justify-end overflow-hidden rounded-t-3xl px-5 pt-13 pb-5 text-white lg:min-h-[236px]"
          style={{ background: coverOf(topic) }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-0 opacity-25 [background-image:radial-gradient(white_1px,transparent_1.5px)] [background-size:14px_14px] [mask-image:linear-gradient(to_bottom_left,black,transparent_70%)]"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="absolute -top-4 right-2 size-28 text-white/15"
          >
            <path
              d="M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z"
              fill="currentColor"
            />
          </svg>
          <div className="relative flex flex-col gap-2 lg:gap-1">
            <p className="text-xs font-semibold tracking-[0.08em] text-white/80 uppercase lg:tracking-[0.1em] lg:text-white">
              {attribution}
            </p>
            <h2 className="line-clamp-2 text-[23px] leading-[1.15] font-bold tracking-[-0.02em] text-balance lg:line-clamp-3 lg:text-[30px] lg:leading-[1.08] lg:tracking-[-0.025em]">
              {title}
            </h2>
          </div>
        </div>
        {/* The tear line, dotted (a dashed border marks AI text, AI-1), with its notches
          cut into the card's edges, in the colour of the deck's table. */}
        <div aria-hidden="true" className="relative h-0">
          <span className="absolute top-0 -left-px size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline bg-well [clip-path:inset(0_0_0_50%)]" />
          <span className="absolute top-0 -right-px size-7 translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline bg-well [clip-path:inset(0_50%_0_0)]" />
          <span className="absolute inset-x-6 -top-2.5 border-t-[3px] border-dotted border-white/60" />
        </div>
        <div className="flex flex-col p-5 lg:text-[15px] lg:leading-normal">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="inline-flex h-7 items-center gap-1.5 rounded-full bg-well px-3 text-[13px] font-semibold text-ink-soft lg:px-2.5">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              {length}
            </p>
            {/* Shown at the cover's top left (owner, 2026-11-29); read after the
              length, as before. */}
            {state === null ? null : (
              <p className="absolute top-4 left-5 z-10 inline-flex h-7 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-go-text shadow-sm before:size-1.5 before:rounded-full before:bg-current">
                {state}
              </p>
            )}
            {labels.length === 0 ? null : (
              <p className="inline-flex h-7 items-center rounded-full border border-hairline px-3 text-[13px] font-medium text-ink-muted lg:px-2.5">
                {labels.join(" · ")}
              </p>
            )}
          </div>
          {projectNote !== null ? (
            // P2-W12-S05 (AI-1, AI-3): the user's own project note, labelled AI and
            // naming the repositories. It replaces the why-this-matters note (owner,
            // 2026-10-29).
            <div className="mt-3">
              <AiBox>
                <span className="font-semibold">
                  For your{" "}
                  {projectNote.repositories.length > 1 ? "projects" : "project"}{" "}
                  {projectNote.repositories.join(", ")}:
                </span>{" "}
                {projectNote.text}
              </AiBox>
            </div>
          ) : reasons === null ? null : (
            // ADR-0027: the why-this-matters note, in the project note's type and
            // shape (owner, 2026-10-29). Solid line, no AI label: the dashed box marks
            // AI text (AI-1).
            <p className="mt-3 rounded-xl border border-hairline px-3 py-2 text-ink">
              {reasons.text}
            </p>
          )}
          {yourNote === null ? null : (
            <p className="mt-2 line-clamp-2 text-sm whitespace-pre-line">
              <span className="font-semibold">Your note: </span>
              {yourNote}
            </p>
          )}
          <div className="flex items-center gap-2 pt-4">
            {readLink}
            {controls}
          </div>
        </div>
      </Card>
    </article>
  );
}
