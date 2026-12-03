import Link from "next/link";
import { outHref, readHref } from "../server/outbound";
import type { ContinueCard } from "../server/ports";
import { continueAction } from "./finish/actions";

const CONTINUE =
  "inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-ink px-4 text-sm font-semibold text-page";

// Continue cards (§3.2, §5C, Q-P1-40, P1-W5-S03). ADR-0058: an article opened and not
// completed, opened again at its own link; the open counts as continue_clicked, and the
// return prompt asks about it like any other card.
// Owner (2026-11-29): only the most recent one; the rest are in the Library's History.
// Owner's design (2026-11-29): a compact card under the deck, beside the review queue.
export function ContinueReading({ cards }: { cards: ContinueCard[] }) {
  const card = cards[0];
  if (card === undefined) return null;
  const label = `Continue reading: ${card.articleTitle}`;
  return (
    // Owner's deck design (2026-11-29): one line of label and View all, the title and
    // its source, then Continue and an × to dismiss.
    <section
      aria-labelledby="continue-reading"
      className="flex min-w-0 flex-wrap items-center gap-3 rounded-[22px] border border-hairline py-4 pr-4 pl-5"
    >
      {/* On a phone the actions wrap under the title rather than squeeze it. */}
      <div className="min-w-0 flex-[1_1_220px]">
        <div className="flex items-baseline gap-2">
          <h2
            id="continue-reading"
            className="text-[13px] font-semibold text-ink-muted"
          >
            Continue reading
          </h2>
          {cards.length > 1 ? (
            <Link
              href="/library?tab=history"
              className="text-[13px] font-semibold text-ink-soft underline underline-offset-2"
            >
              View all
            </Link>
          ) : null}
        </div>
        <h3 className="mt-0.5 truncate text-[17px] leading-[1.3] font-semibold">
          {card.articleTitle}
        </h3>
        <p className="mt-px text-sm text-ink-muted">
          {card.estimatedMinutes === null
            ? card.sourceName
            : `${card.sourceName} · ${String(card.estimatedMinutes)} min`}
        </p>
      </div>
      {/* Every card says Continue, so the name says which; the visible word leads it
        (WCAG 2.5.3). In Interval's reader when the publisher allows framing
        (ADR-0018), asking on close. */}
      {card.frameable ? (
        <a
          href={readHref({ itemId: card.itemId, from: "continue" })}
          data-read-item={card.itemId}
          aria-label={label}
          className={CONTINUE}
        >
          Continue
        </a>
      ) : (
        <a
          href={outHref({
            itemId: card.itemId,
            from: "continue",
            target: "article",
          })}
          data-item={card.itemId}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          className={CONTINUE}
        >
          Continue
        </a>
      )}
      <form action={continueAction} className="shrink-0">
        <input type="hidden" name="itemId" value={card.itemId} />
        {/* An icon: its name says what it dismisses. */}
        <button
          type="submit"
          aria-label={`Dismiss ${card.articleTitle}`}
          title="Dismiss"
          className="flex size-10 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-well"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-[18px]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </form>
    </section>
  );
}
