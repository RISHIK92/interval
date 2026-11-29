import type { ReactNode } from "react";
import type { Difficulty, Topic } from "@interval/db";
import { LEVEL_NAMES, TOPIC_NAMES } from "./ChoicesFields";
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
  // ADR-0058: "Continue reading" or "Completed"; "Picked for you" for an unread
  // article (owner's design, 2026-11-29).
  state: string;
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
  const className =
    "inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 font-semibold text-page lg:h-[50px] lg:basis-45 lg:py-0 lg:text-base";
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
    // order, is unchanged. Owner's design (2026-11-29): on wide screens the card fills
    // its slot's width, the cover on the left and the details on the right; phones keep
    // the ticket.
    // Owner (2026-11-29): a shorter cover on phones. On wide screens the card is as
    // tall as the review card beside it (its 176 px stage and body, 415 px measured),
    // the cover's text sits inside it, and the details stand centred with no gap
    // between the note and the actions.
    <article className="flex h-full items-center justify-center">
      <Card className="relative flex w-full max-w-[440px] flex-col lg:h-[415px] lg:max-w-none lg:flex-row">
        {/* The cover: the source and the title, large, on the topic's colours (a
          neutral ground when the source names none), over a dot grid. On phones its
          top padding clears the state chip, so a wrapped title never runs under it. */}
        <div
          className="relative flex min-h-32 flex-col justify-end overflow-hidden rounded-t-3xl px-5 pt-13 pb-5 text-white lg:flex-[1_1_280px] lg:rounded-tr-none lg:rounded-bl-3xl lg:p-0"
          style={{
            background:
              topic === null
                ? "linear-gradient(135deg, #3f3f46, #18181b)"
                : `linear-gradient(135deg, var(--${topic}-left), var(--${topic}-right))`,
          }}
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
          <div className="relative flex flex-col gap-2 lg:absolute lg:inset-x-[22px] lg:bottom-[22px] lg:gap-1">
            <p className="text-xs font-semibold tracking-[0.08em] text-white/80 uppercase lg:text-[13px] lg:text-white">
              {attribution}
            </p>
            <h2 className="line-clamp-2 text-[23px] leading-[1.15] font-bold tracking-[-0.02em] text-balance lg:text-[32px] lg:leading-[1.1]">
              {title}
            </h2>
          </div>
        </div>
        {/* The tear line, dotted (a dashed border marks AI text, AI-1), with its notches
          cut into the card's edges. The wide card has none. */}
        <div aria-hidden="true" className="relative h-0 lg:hidden">
          <span className="absolute top-0 -left-px size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline bg-page [clip-path:inset(0_0_0_50%)]" />
          <span className="absolute top-0 -right-px size-7 translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline bg-page [clip-path:inset(0_50%_0_0)]" />
          <span className="absolute inset-x-6 -top-2.5 border-t-[3px] border-dotted border-white/60" />
        </div>
        <div className="flex flex-col p-5 lg:min-w-0 lg:flex-[1.3_1_320px] lg:justify-center lg:gap-4 lg:px-6 lg:py-[22px] lg:text-[15px] lg:leading-normal">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="inline-flex h-7 items-center gap-1.5 rounded-full bg-well px-3 text-[13px] font-semibold text-ink-soft">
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
            <p className="absolute top-4 left-5 z-10 inline-flex h-7 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-go-text shadow-sm before:size-1.5 before:rounded-full before:bg-current lg:top-[22px] lg:left-[22px]">
              {state}
            </p>
            {labels.length === 0 ? null : (
              <p className="inline-flex h-7 items-center rounded-full border border-hairline px-3 text-[13px] font-medium text-ink-muted">
                {labels.join(" · ")}
              </p>
            )}
          </div>
          {projectNote !== null ? (
            // P2-W12-S05 (AI-1, AI-3): the user's own project note, labelled AI and
            // naming the repositories. It replaces the why-this-matters note (owner,
            // 2026-10-29).
            <div className="mt-3 lg:mt-0">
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
            <p className="mt-3 rounded-xl border border-hairline px-3 py-2 text-ink lg:mt-0">
              {reasons.text}
            </p>
          )}
          {yourNote === null ? null : (
            <p className="mt-2 line-clamp-2 text-sm whitespace-pre-line lg:mt-0">
              <span className="font-semibold">Your note: </span>
              {yourNote}
            </p>
          )}
          <div className="flex items-center gap-2 pt-4 lg:pt-1">
            {readLink}
            {controls}
          </div>
        </div>
      </Card>
    </article>
  );
}
