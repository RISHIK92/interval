import { type PathNext, QUIZ_SECONDS } from "../server/ports";
import { ReadingLink } from "./paths/ReadingLink";
import { SkipSection } from "./paths/SkipSection";
import { startCheckpointAction } from "./quiz/actions";
import { Card } from "./ui/Card";

const BUTTON =
  "inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-page transition-transform motion-safe:active:scale-[0.98]";
const META = "text-[13px] font-medium text-ink-muted";

// P2-W10-S06 (REC-1, Q-P2-27): the active path's next step, the feed's first card.
// Like every card, it says why it's here (§5B). Owner (2026-11-29): compact and
// centred in its slot, like the review card, on a stage showing the route: the
// section's readings as stops, this one lit, and the checkpoint's flag at the end.
export function PathCard({ next }: { next: PathNext }) {
  return (
    <article className="group flex h-full items-center justify-center">
      <Card className="w-full max-w-[380px] overflow-hidden border-(--distributed-systems-top)">
        <Route next={next} />
        <div className="flex flex-col gap-4 p-5">
          {next.kind === "reading" ? (
            <>
              <div>
                <h2 className="text-[19px] leading-tight font-semibold tracking-[-0.02em]">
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
              <div className="flex">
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
                <h2 className="text-[19px] leading-tight font-semibold tracking-[-0.02em]">
                  Checkpoint · {next.concepts.join(", ")}
                </h2>
                <p className={`mt-1 ${META}`}>
                  {QUIZ_SECONDS} seconds. Pass {next.passMark} of {next.size}{" "}
                  {next.next === null
                    ? "to finish the path."
                    : `to unlock ${next.next.join(", ")}.`}
                </p>
              </div>
              <form action={startCheckpointAction} className="flex">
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

// The stage: which path, then the route through this section. Only the path's name is
// a link; the drawing is decorative, the text below says the same.
function Route({ next }: { next: PathNext }) {
  const total = next.kind === "reading" ? Math.min(next.of, STOPS) : 0;
  const at = next.kind === "reading" ? Math.min(next.n, total) - 1 : -1;
  const done = next.kind === "checkpoint";
  return (
    <div
      className="flex min-h-[176px] flex-col justify-between gap-5 px-5 pt-5 pb-6 text-white"
      style={{
        background:
          "linear-gradient(135deg, var(--distributed-systems-left), var(--distributed-systems-right))",
      }}
    >
      <p className="flex flex-col gap-0.5 text-xs font-semibold tracking-wide text-white/75">
        Next in your path:{" "}
        <a
          href={`/paths/${next.pathId}`}
          className="text-[17px] leading-tight font-bold tracking-[-0.01em] text-white underline-offset-2 hover:underline"
        >
          {next.pathName}
        </a>
      </p>
      <div aria-hidden="true" className="flex items-center">
        {done ? (
          // The section's readings are behind: a finished track up to the flag.
          <span className="mr-1.5 h-1 flex-1 rounded-full bg-white" />
        ) : (
          Array.from({ length: total }, (_, i) => (
            <span key={i} className="flex flex-1 items-center">
              <span
                className={`relative flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  i <= at
                    ? "bg-white text-(--distributed-systems-right)"
                    : "border-2 border-white/45 text-white/75"
                } ${i === at ? "ring-4 ring-white/35" : ""}`}
              >
                {i === at ? (
                  <span className="absolute inset-0 rounded-full bg-white/50 motion-safe:animate-ping" />
                ) : null}
                <span className="relative">{i < at ? "✓" : i + 1}</span>
              </span>
              <span
                className={`mx-1.5 h-1 flex-1 rounded-full ${i < at ? "bg-white" : "bg-white/30"}`}
              />
            </span>
          ))
        )}
        <span
          className={`relative flex size-9 shrink-0 items-center justify-center rounded-xl ${
            done
              ? "bg-white text-(--distributed-systems-right) ring-4 ring-white/35"
              : "bg-white/20 text-white"
          }`}
        >
          {done ? (
            <span className="absolute inset-0 rounded-xl bg-white/50 motion-safe:animate-ping" />
          ) : null}
          <svg
            viewBox="0 0 24 24"
            className="relative size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 21V4h11l-2 4 2 4H5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
