import { startReviewAction } from "./quiz/actions";
import { reviewMinutes } from "./reviewTime";
import { Card } from "./ui/Card";

// Owner (2026-11-29): the path card takes the review card's size, so the two match
// in the deck; the height fits the review card with two concepts named.
export const SAME_AS_REVIEW =
  "flex w-full max-w-[380px] min-h-[416px] flex-col";

const NAMED = 2; // then "and N more" (owner, 2026-10-30)

const recalled = (days: number | null) =>
  days === null
    ? "not recalled yet"
    : days === 0
      ? "last recalled today"
      : days === 1
        ? "last recalled yesterday"
        : `last recalled ${String(days)} days ago`;

// P2-W9-S06 (Q-P2-17, REC-1 "due reviews"): the feed's second card when anything is
// due; its button starts the review (owner, 2026-10-30), as the Library's does. Like every card, it says why it's here
// (§5B).
// Owner (2026-10-30): it looks like a quiz about to start, each due concept a question
// tile (the quiz's option shape) saying when it was last recalled.
export function ReviewCard({
  due,
}: {
  due: { name: string; daysSince: number | null }[];
}) {
  const one = due.length === 1;
  const more = due.length - NAMED;
  return (
    // Owner (2026-11-28): a compact card, centred in its slot instead of stretched to
    // the row, styled as a quiz round about to start.
    <article className="group flex h-full items-center justify-center">
      <Card
        className={`${SAME_AS_REVIEW} overflow-hidden border-(--review-top)`}
      >
        <Stage count={due.length} />
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div>
            <h2 className="text-[19px] leading-tight font-semibold tracking-[-0.02em]">
              Review {one ? "1 concept" : `${String(due.length)} concepts`} ·
              about {reviewMinutes(due.length)} min
            </h2>
            <p className="mt-1 text-[13px] font-medium text-ink-muted">
              Due for review: can you still recall {one ? "this" : "these"}?
            </p>
          </div>
          {/* Each due concept as a quiz's answer tile. */}
          <ol className="flex flex-col gap-1.5">
            {due.slice(0, NAMED).map((concept, i) => (
              <li
                key={concept.name}
                className="flex items-center gap-2.5 rounded-xl border border-hairline bg-(--review-tint) px-2.5 py-2"
              >
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-card text-xs font-bold text-(--review-line)"
                >
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">
                    {concept.name}
                  </span>
                  <span className="shrink-0 text-xs font-medium text-ink-muted">
                    {recalled(concept.daysSince)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <form
            action={startReviewAction}
            className="mt-auto flex items-center gap-3"
          >
            {more > 0 ? (
              <p className="shrink-0 text-[13px] text-ink-muted">
                and {more} more
              </p>
            ) : null}
            <button
              type="submit"
              className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-page transition-transform motion-safe:active:scale-[0.98]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-[13px]"
              >
                <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
              </svg>
              Start quiz
            </button>
          </form>
        </div>
      </Card>
    </article>
  );
}

const DOTS = 10;

// The quiz's stage, in the design system's Review family: the deck of question cards,
// fanning out on hover, the front one showing how many are due, and a dot per
// question. Decorative: the heading says the count.
function Stage({ count }: { count: number }) {
  const back =
    "absolute top-1/2 left-1/2 h-[92px] w-[124px] rounded-2xl transition-transform duration-300";
  return (
    <div
      aria-hidden="true"
      className="relative h-[176px] px-4 pt-3.5"
      style={{
        background:
          "linear-gradient(135deg, var(--review-left), var(--review-right))",
      }}
    >
      <div className="relative z-10 flex items-center justify-between">
        <span className="flex h-6 items-center gap-1.5 rounded-full bg-white/18 px-2.5 text-xs font-semibold text-white">
          <svg viewBox="0 0 24 24" className="size-3">
            <rect
              x="3"
              y="7"
              width="13"
              height="14"
              rx="3.5"
              fill="currentColor"
              opacity="0.5"
            />
            <rect
              x="8"
              y="3"
              width="13"
              height="14"
              rx="3.5"
              fill="currentColor"
            />
          </svg>
          Spaced review
        </span>
        <span className="flex items-center gap-1">
          {Array.from({ length: Math.min(count, DOTS) }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full ${i === 0 ? "w-4 bg-white" : "w-1.5 bg-white/40"}`}
            />
          ))}
          {count > DOTS ? (
            <span className="ml-0.5 text-[11px] font-bold text-white">
              +{count - DOTS}
            </span>
          ) : null}
        </span>
      </div>
      <span
        className={`${back} -translate-x-[78%] -translate-y-[38%] -rotate-12 bg-white/25 motion-safe:group-hover:-translate-x-[92%] motion-safe:group-hover:-rotate-[18deg]`}
      />
      <span
        className={`${back} -translate-x-[22%] -translate-y-[38%] rotate-12 bg-white/35 motion-safe:group-hover:-translate-x-[8%] motion-safe:group-hover:rotate-[18deg]`}
      />
      <div
        className={`${back} flex -translate-x-1/2 -translate-y-[38%] flex-col items-center justify-center bg-card shadow-card motion-safe:group-hover:-translate-y-[46%]`}
      >
        <span className="text-[10px] font-bold tracking-[0.14em] text-(--review-line)">
          QUIZ
        </span>
        <span className="text-[34px] leading-none font-bold tracking-[-0.03em] text-ink">
          {count}
        </span>
        <span className="text-[11px] font-semibold text-ink-muted">
          {count === 1 ? "concept due" : "concepts due"}
        </span>
      </div>
    </div>
  );
}
