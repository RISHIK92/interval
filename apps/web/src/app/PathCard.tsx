import { type PathNext, QUIZ_SECONDS } from "../server/ports";
import { ReadingLink } from "./paths/ReadingLink";
import { SkipSection } from "./paths/SkipSection";
import { startCheckpointAction } from "./quiz/actions";
import { SAME_AS_REVIEW } from "./ReviewCard";
import { Card } from "./ui/Card";

const BUTTON =
  "inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-page transition-transform motion-safe:active:scale-[0.98]";
const META = "text-sm font-medium text-ink-muted";

// P2-W10-S06 (REC-1, Q-P2-27): the next step of the active path last worked on
// (ADR-0066), the feed's first card.
// Like every card, it says why it's here (§5B). Owner (2026-11-29): centred in its
// slot, on a stage showing the route: the section's readings as stops, this one lit,
// and the checkpoint's flag at the end; taller and wider in the deck (owner, same day).
export function PathCard({ next }: { next: PathNext }) {
  return (
    <article className="group flex h-full items-center justify-center">
      <Card
        className={`${SAME_AS_REVIEW} overflow-hidden border-(--distributed-systems-top)`}
      >
        <Route next={next} />
        <div className="flex flex-1 flex-col gap-4 p-5">
          {next.kind === "reading" ? (
            <>
              <div>
                <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em]">
                  {next.reading.articleTitle}
                </h2>
                <p className={`mt-1 ${META}`}>
                  {next.concepts.join(", ")} · reading {next.n} of {next.of}
                  {next.reading.minutes === null
                    ? ""
                    : ` · ${String(next.reading.minutes)} min`}{" "}
                  · {next.reading.sourceName}
                </p>
              </div>
              {/* Q-P2-29: mastered already; nothing is skipped without a tap. */}
              {next.mastered ? (
                <div className="flex items-center gap-2 rounded-xl bg-(--distributed-systems-tint) px-3 py-2">
                  <span
                    id={`known-${next.sectionId}`}
                    className="text-sm font-semibold"
                  >
                    You know this
                  </span>
                  <SkipSection
                    describedBy={`known-${next.sectionId}`}
                    sectionId={next.sectionId}
                    name={next.concepts.join(", ")}
                    reason="mastered"
                    back="/"
                  />
                </div>
              ) : null}
              <div className="mt-auto flex">
                <ReadingLink
                  reading={next.reading}
                  label="Start reading"
                  pathId={next.pathId}
                  className={BUTTON}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em]">
                  Checkpoint · {next.concepts.join(", ")}
                </h2>
                <p className={`mt-1 ${META}`}>
                  {QUIZ_SECONDS} seconds. Pass {next.passMark} of {next.size}{" "}
                  {next.next === null
                    ? "to finish the path."
                    : `to unlock ${next.next.join(", ")}.`}
                </p>
              </div>
              <form action={startCheckpointAction} className="mt-auto flex">
                <input type="hidden" name="sectionId" value={next.sectionId} />
                <input type="hidden" name="back" value="/" />
                <button type="submit" className={BUTTON}>
                  Take the checkpoint
                </button>
              </form>
            </>
          )}
        </div>
      </Card>
    </article>
  );
}

const STOPS = 8;
// The line's course across the stage (viewBox 340 × 125): a gentle S.
const X0 = 24;
const X1 = 312;
const lineY = (x: number) =>
  76 + 22 * Math.sin(((x - X0) / (X1 - X0)) * 2 * Math.PI);
const course = (from: number, to: number) => {
  const points: string[] = [];
  for (let x = from; x <= to; x += 4)
    points.push(`${x.toFixed(1)},${lineY(x).toFixed(1)}`);
  points.push(`${to.toFixed(1)},${lineY(to).toFixed(1)}`);
  return points.join(" ");
};
const LINE = "var(--distributed-systems-left)";

// The stage, a metro map (owner, 2026-11-29): the path is a line, the section's
// readings its stations (passed, here, ahead) and the checkpoint its terminus. The
// path's name sits on the line's sign; the map is decorative, the text below says
// the same.
function Route({ next }: { next: PathNext }) {
  const done = next.kind === "checkpoint";
  const total = next.kind === "reading" ? Math.min(next.of, STOPS) : 3;
  const at = next.kind === "reading" ? Math.min(next.n, total) - 1 : total;
  const step = (X1 - X0) / total;
  const stations = Array.from({ length: total }, (_, i) => X0 + i * step);
  const here = done ? X1 : (stations[at] ?? X0);
  return (
    <div className="relative overflow-hidden bg-[#0e1530] px-5 pt-5 pb-1 text-white">
      <span
        aria-hidden="true"
        className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgb(255_255_255/0.07)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.07)_1px,transparent_1px)] [background-size:22px_22px]"
      />
      <p className="relative flex flex-col items-start gap-1.5 text-xs font-semibold tracking-wide text-white/70">
        Next in your path:{" "}
        <a
          href={`/paths/${next.pathId}`}
          className="flex items-center gap-2 rounded-lg bg-white py-1 pr-3 pl-1 text-[15px] leading-tight font-bold tracking-[-0.01em] text-[#0e1530] hover:underline"
        >
          <span
            aria-hidden="true"
            className="size-5 rounded-md"
            style={{ background: LINE }}
          />
          {next.pathName}
        </a>
      </p>
      <svg
        aria-hidden="true"
        viewBox="0 0 340 125"
        className="relative -mx-1 mt-1 block w-[calc(100%+0.5rem)]"
      >
        {/* Ahead: the line dimmed; behind: lit. */}
        <polyline
          points={course(X0, X1)}
          fill="none"
          stroke={LINE}
          strokeOpacity="0.3"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={course(X0, here)}
          fill="none"
          stroke={LINE}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {stations.map((x, i) => (
          <circle
            key={x}
            cx={x}
            cy={lineY(x)}
            r={i === at ? 9 : 6}
            fill={i === at ? "white" : i < at || done ? LINE : "#0e1530"}
            stroke={LINE}
            strokeWidth={i === at ? 4 : 3}
          />
        ))}
        {/* The terminus: the checkpoint. */}
        <rect
          x={X1 - 11}
          y={lineY(X1) - 11}
          width="22"
          height="22"
          rx="6"
          fill={done ? "white" : "#0e1530"}
          stroke={done ? "white" : LINE}
          strokeWidth="3"
        />
        <path
          d={`M${String(X1 - 4)} ${String(lineY(X1) + 6)}V${String(lineY(X1) - 6)}h7l-1.5 3 1.5 3h-7`}
          fill="none"
          stroke={done ? "#0e1530" : "white"}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* You are here: a pin over the current stop, pulsing. */}
        <circle
          cx={here}
          cy={lineY(here)}
          r="14"
          fill="white"
          opacity="0.25"
          className="origin-center motion-safe:animate-ping [transform-box:fill-box]"
        />
        <polygon
          points={`${String(here - 7)},${String(lineY(here) - 28)} ${String(here + 7)},${String(lineY(here) - 28)} ${String(here)},${String(lineY(here) - 14)}`}
          fill="white"
        />
        <circle cx={here} cy={lineY(here) - 34} r="11" fill="white" />
        <circle cx={here} cy={lineY(here) - 34} r="4.5" fill={LINE} />
      </svg>
    </div>
  );
}
