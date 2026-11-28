import Link from "next/link";
import { outHref, readHref } from "../server/outbound";
import type { ContinueCard } from "../server/ports";
import { continueAction } from "./finish/actions";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";

const CONTINUE =
  "inline-flex items-center justify-center rounded-full bg-ink px-5 py-2.5 font-semibold text-page";

// Continue cards (§3.2, §5C, Q-P1-40, P1-W5-S03): pinned above the feed. ADR-0058: an
// article opened and not completed, opened again at its own link; the open counts as
// continue_clicked, and the return prompt asks about it like any other card.
// Owner (2026-11-29): only the most recent one; the rest are in the Library's History.
export function ContinueReading({ cards }: { cards: ContinueCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section aria-label="Continue reading" className="my-6">
      <h2 className="text-section">Continue reading</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {cards.slice(0, 1).map((card) => {
          const label = `Continue reading: ${card.articleTitle}`;
          return (
            <li key={card.itemId}>
              <Card className="p-4">
                <h3 className="font-semibold">{card.articleTitle}</h3>
                <p className="text-sm text-ink-muted">
                  {card.estimatedMinutes === null
                    ? card.sourceName
                    : `${card.sourceName} · ${String(card.estimatedMinutes)} min`}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  {/* Every card says Continue, so the name says which; the visible
                    word leads it (WCAG 2.5.3). In Interval's reader when the
                    publisher allows framing (ADR-0018), asking on close. */}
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
                    <Button
                      type="submit"
                      variant="secondary"
                      aria-label={`Dismiss ${card.articleTitle}`}
                    >
                      Dismiss
                    </Button>
                  </form>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {cards.length > 1 ? (
        <Link
          href="/library#history"
          className="mt-2 inline-block text-sm font-semibold text-ink-muted underline-offset-4 hover:underline"
        >
          View more
        </Link>
      ) : null}
    </section>
  );
}
