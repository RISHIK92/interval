import Link from "next/link";
import { outHref, readHref } from "../server/outbound";
import type { ContinueCard } from "../server/ports";
import { continueAction } from "./finish/actions";

const CONTINUE =
  "inline-flex h-10 items-center justify-center rounded-full bg-ink px-4 text-sm font-semibold text-page";

// Continue cards (§3.2, §5C, Q-P1-40, P1-W5-S03). ADR-0058: an article opened and not
// completed, opened again at its own link; the open counts as continue_clicked, and the
// return prompt asks about it like any other card.
// Owner (2026-11-29): only the most recent one; the rest are in the Library's History.
// Owner's design (2026-11-29): a compact card under the feed row, beside the review
// queue.
export function ContinueReading({ cards }: { cards: ContinueCard[] }) {
  const card = cards[0];
  if (card === undefined) return null;
  const label = `Continue reading: ${card.articleTitle}`;
  return (
    <section
      aria-labelledby="continue-reading"
      className="flex flex-col gap-2.5 rounded-[22px] border border-hairline px-5 py-[18px]"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2
          id="continue-reading"
          className="text-sm font-semibold text-ink-muted"
        >
          Continue reading
        </h2>
        {cards.length > 1 ? (
          <Link
            href="/library#history"
            className="text-sm font-semibold text-ink-soft underline underline-offset-2"
          >
            View all
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[17px] leading-[1.3] font-semibold">
            {card.articleTitle}
          </h3>
          <p className="mt-[3px] text-sm text-ink-muted">
            {card.estimatedMinutes === null
              ? card.sourceName
              : `${card.sourceName} · ${String(card.estimatedMinutes)} min`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {/* Every card says Continue, so the name says which; the visible word leads
            it (WCAG 2.5.3). In Interval's reader when the publisher allows framing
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
          <form action={continueAction}>
            <input type="hidden" name="itemId" value={card.itemId} />
            <button
              type="submit"
              aria-label={`Dismiss ${card.articleTitle}`}
              className="h-10 cursor-pointer rounded-full px-3 text-sm font-semibold text-ink-soft"
            >
              Dismiss
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
