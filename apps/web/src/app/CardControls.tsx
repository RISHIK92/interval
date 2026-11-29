import type { ReasonKind } from "../server/ports";
import { feedbackAction } from "./feedback/actions";
import { StartQuiz, ZAP } from "./quiz/StartQuiz";

// Round icon buttons beside the card's pill (design screen 2).
const ROUND =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-hairline bg-page text-ink lg:size-[50px] lg:border-[1.5px] lg:border-hairline-strong lg:bg-transparent";
// Owner (2026-11-29): an icon button names itself on hover or focus. The visible label
// is for sighted users; screen readers already hear the button's own name.
const TIP =
  "pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 rounded-lg bg-ink px-2 py-1 text-xs font-semibold whitespace-nowrap text-page opacity-0 transition-opacity";
const MENU_ITEM =
  "w-full rounded-xl px-3 py-2 text-left hover:bg-well focus-visible:bg-well";

// ADR-0026/0027: how each reason is named when reporting it. Kinds the worker no
// longer states stay for older reports: topic and level (before ADR-0027) and length
// (`time_fit`, before ADR-0058).
const REASON_LABELS: Record<ReasonKind, string> = {
  explore: "Something new to try",
  topic_match: "Your topics",
  goal_match: "Your goal",
  project_match: "Your project",
  level_fit: "Your level",
  time_fit: "Its length",
  quality: "A trusted source",
  freshness: "New this week",
};

// ADR-0006 C-20: Save on the card; the other controls in its overflow menu. One form
// per card: the pressed button names the control (no client script needed).
export function CardControls({
  itemId,
  title,
  saved,
  testable,
  reasons = [],
}: {
  itemId: string;
  title: string;
  saved: boolean;
  // P2-W9-S02, ADR-0058: Quiz me on the article, when it has questions.
  testable: boolean;
  // ADR-0027: the reason the card's explanation states, to report it as wrong.
  reasons?: ReasonKind[];
}) {
  // Every card has these buttons: the title tells them apart for a screen reader. The
  // Save button is only an icon, so its label is its whole name.
  return (
    <div className="flex shrink-0 items-center gap-2">
      {!testable ? null : (
        <span className="group/tip relative inline-flex">
          <StartQuiz
            itemId={itemId}
            back="/"
            label={`Quiz me: ${title}`}
            className={ROUND}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d={ZAP} />
            </svg>
          </StartQuiz>
          <span
            aria-hidden="true"
            className={`${TIP} group-focus-within/tip:opacity-100 group-hover/tip:opacity-100`}
          >
            Quiz me
          </span>
        </span>
      )}
      <form
        action={feedbackAction}
        aria-label={`Actions for ${title}`}
        className="flex shrink-0 items-center gap-2"
      >
        <input type="hidden" name="itemId" value={itemId} />
        <span className="group/tip relative inline-flex">
          <button
            type="submit"
            name="control"
            value={saved ? "unsave" : "save"}
            aria-label={saved ? `Saved: unsave ${title}` : `Save ${title}`}
            className={ROUND}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill={saved ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d="M6 3h12v18l-6-4-6 4z" />
            </svg>
          </button>
          <span
            aria-hidden="true"
            className={`${TIP} group-focus-within/tip:opacity-100 group-hover/tip:opacity-100`}
          >
            {saved ? "Saved" : "Save"}
          </span>
        </span>
        <details className="group/tip relative">
          <summary
            className={`${ROUND} list-none [&::-webkit-details-marker]:hidden`}
          >
            <span aria-hidden="true">…</span>
            <span className="sr-only">More options</span>
          </summary>
          {/* Not while the menu is open: the menu says the rest. */}
          <span
            aria-hidden="true"
            className={`${TIP} group-open/tip:hidden group-has-[summary:focus-visible]/tip:opacity-100 group-has-[summary:hover]/tip:opacity-100`}
          >
            More
          </span>
          {/* To the left of the button, rising from its foot: inside the card, where the
          sideways feed row can't clip it (ADR-0019). */}
          <div className="absolute right-full bottom-0 z-20 mr-2 flex w-52 flex-col rounded-2xl border border-hairline bg-page p-1 shadow-card">
            <button
              type="submit"
              name="control"
              value="more_like_this"
              className={MENU_ITEM}
            >
              More like this
            </button>
            <button
              type="submit"
              name="control"
              value="less_like_this"
              className={MENU_ITEM}
            >
              Less like this
            </button>
            <button
              type="submit"
              name="control"
              value="not_interested"
              className={MENU_ITEM}
            >
              Not interested
            </button>
            <button
              type="submit"
              name="control"
              value="hide_source"
              className={MENU_ITEM}
            >
              Hide this source
            </button>
            {reasons.length === 0 ? null : (
              <details>
                <summary
                  className={`${MENU_ITEM} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                >
                  A reason is wrong
                </summary>
                <div className="flex flex-col pl-3">
                  {reasons.map((reason) => (
                    <button
                      key={reason}
                      type="submit"
                      name="control"
                      value={`wrong_reason:${reason}`}
                      className={`${MENU_ITEM} text-sm`}
                    >
                      {REASON_LABELS[reason]}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        </details>
      </form>
    </div>
  );
}
