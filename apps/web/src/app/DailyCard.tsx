import type { DailyStatus } from "../server/ports";
import { startDailyAction } from "./quiz/actions";
import { streakText } from "./streakText";

const BUTTON =
  "cursor-pointer rounded-full bg-ink px-5 py-2.5 font-semibold text-page";

// Play's daily challenge card (§6.3): start it, carry on, or see today's result and
// the streak (Q-P3-07).
export function DailyPlay({ status }: { status: DailyStatus }) {
  const { today } = status;
  const kept = streakText(status.streak);
  return (
    <div className="mt-auto flex flex-col gap-2 pt-2">
      {kept === null ? null : <p className="text-sm font-semibold">{kept}</p>}
      {today === "none" ? (
        <p className="text-sm text-ink-muted">No challenge today</p>
      ) : today === "open" || !today.finished ? (
        <form action={startDailyAction}>
          <button type="submit" className={BUTTON}>
            {today === "open"
              ? "Start today's challenge"
              : "Carry on with today's challenge"}
          </button>
        </form>
      ) : (
        <p className="text-sm">
          Today: {today.points} points ·{" "}
          <a
            href={`/quiz/${today.attemptId}/results`}
            className="font-semibold underline underline-offset-2"
          >
            See your results
          </a>
        </p>
      )}
    </div>
  );
}
