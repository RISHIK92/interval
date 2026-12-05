import { AiDrafted } from "../../../ui/AiDrafted";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { quizzes, sessionReader } from "../../../../server/container";
import { missed, points } from "@interval/scoring";
import {
  BIGINT_ID,
  checkpointHome,
  type EstimateSource,
} from "../../../../server/ports";
import type { LearnerState } from "@interval/db";
import { STATE_WORDS } from "../../../learnerState";
import { amount, verdict } from "../../estimateText";
import { SourceAnchor, sourceLink } from "../../sourceLink";
import { StartQuiz } from "../../StartQuiz";
import { ShareButton } from "./ShareButton";
import {
  startBookCheckpointAction,
  startCheckpointAction,
} from "../../actions";

export const dynamic = "force-dynamic";

// Test 60s results (P2-W9-S02; wireframe 14, variant test): how it went, each
// concept's state, and (ADR-0058) the article's quiz offered again. A checkpoint's (P2-W10-S04, Q-P2-26) says
// whether it passed and what that unlocked (a book chapter's, P2-W11-S06: what is now
// practiced), or offers another try.
// ADR-0058: no chip rides along any more; a stray ?chip= from an old link is ignored.
export default async function ResultsPage({
  params,
}: {
  params: Promise<{ attempt: string }>;
}) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  const { attempt: attemptId } = await params;
  if (!BIGINT_ID.test(attemptId)) redirect("/");
  const attempt = await quizzes().attempt(actor.userId, attemptId);
  if (attempt === null) redirect("/");
  if (attempt.finishedAt === null) redirect(`/quiz/${attemptId}`);
  const { itemId, checkpoint, estimation, daily } = attempt;
  // P3-W13-S05: the daily challenge scores in points, as estimation does, and lists
  // its estimates the same way.
  const scored = estimation ?? daily;
  // A game from Play goes back to Play.
  const game = attempt.sprint || daily !== null;
  // A sprint ends at its clock at the latest; a review whenever it was finished.
  const usedMs =
    Math.min(
      attempt.finishedAt.getTime(),
      attempt.endsAt?.getTime() ?? Infinity,
    ) - attempt.startedAt.getTime();
  // The share answered right: the Accuracy stat and the ring.
  const share = attempt.correct / Math.max(1, attempt.answered);
  const stats = [
    scored === null
      ? {
          value: `${String(Math.round(share * 100))}%`,
          label: "Accuracy",
        }
      : {
          value: String(
            Math.round(scored.points / Math.max(1, attempt.answered)),
          ),
          label: "Points an answer",
        },
    {
      value:
        attempt.avgMs === null ? "–" : `${(attempt.avgMs / 1000).toFixed(1)}s`,
      label: "Avg answer",
    },
    {
      value: `${String(Math.max(0, Math.round(usedMs / 1000)))}s`,
      label: "Time used",
    },
  ];
  const link = (source: EstimateSource) => sourceLink(source, actor.isGuest);
  // §6.1 (owner, 2026-10-31): an estimate under half points sends its source back to
  // reading, once per page or article; a sprint's misses, their articles (ADR-0058).
  const readAgain = [
    ...new Map(
      [
        ...(scored?.answers ?? []).flatMap((a) =>
          a.source !== null && missed(a.score) ? [link(a.source)] : [],
        ),
        ...attempt.missed.map((m) => link({ kind: "article", ...m })),
      ].map((l) => [l.href, l]),
    ).values(),
  ];
  const kicker =
    attempt.answered === 0 || scored !== null
      ? null
      : share === 1
        ? "Perfect run"
        : share >= 0.7
          ? "Nice run"
          : share >= 0.4
            ? "Getting there"
            : "Keep at it";
  const back = {
    href:
      checkpoint !== null
        ? checkpointHome(checkpoint.at)
        : attempt.review
          ? "/library"
          : game
            ? "/play"
            : "/",
    label:
      checkpoint !== null
        ? checkpoint.at.kind === "path"
          ? "Back to the path"
          : "Back to the book"
        : attempt.review
          ? "Back to Library"
          : game
            ? "Back to Play"
            : "Back to feed",
  };
  const estimates = scored === null ? [] : scored.answers;
  const hasFollowUps = estimates.length > 0 || readAgain.length > 0;
  // The ring, drawn to the share; a scored round shows its points instead.
  const ring = 2 * Math.PI * 52;
  return (
    // Owner, 2026-12-05 ("completely redesign this page"): a hero with the score as a
    // ring (points for a scored round), the stats in a row and the way on; then each
    // concept's state and what to read again. Phones keep one column.
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pt-8 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:max-w-[64rem] lg:gap-6 lg:px-8 lg:pt-12 lg:pb-14">
      <header
        className="flex flex-col items-center gap-6 rounded-[28px] border-2 border-hairline bg-card p-6 text-center motion-safe:animate-step-in lg:flex-row lg:items-center lg:gap-12 lg:p-10 lg:text-left"
        style={{
          boxShadow: `0 8px 0 ${scored === null && share < 0.4 ? "var(--hairline-strong)" : "var(--go)"}`,
        }}
      >
        {scored === null ? (
          <div
            aria-hidden="true"
            className="relative size-36 shrink-0 lg:size-44"
          >
            <svg viewBox="0 0 120 120" className="size-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                strokeWidth="12"
                className="stroke-track"
              />
              {/* None right draws no arc: a round cap would leave a dot. */}
              {share === 0 ? null : (
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="12"
                  strokeLinecap="round"
                  stroke={share >= 0.4 ? "var(--go)" : "var(--select)"}
                  strokeDasharray={ring}
                  strokeDashoffset={ring * (1 - share)}
                  className="motion-safe:animate-ring-draw"
                  style={{ ["--ring-full" as string]: `${String(ring)}px` }}
                />
              )}
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-4xl font-black tabular-nums lg:text-5xl">
              {String(attempt.correct)}
              <span className="text-ink-muted">
                /{String(attempt.answered)}
              </span>
            </span>
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="flex size-36 shrink-0 -rotate-3 flex-col items-center justify-center rounded-[28px] bg-go/15 text-go-text motion-safe:animate-play-pop lg:size-44"
            style={{ boxShadow: "0 6px 0 var(--go)" }}
          >
            <span className="text-5xl font-black tabular-nums lg:text-6xl">
              {String(scored.points)}
            </span>
            <span className="text-sm font-bold">points</span>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2 lg:items-start">
          {kicker === null ? null : (
            // The heading says the score; this is only its cheer.
            <p
              aria-hidden="true"
              className="-rotate-2 rounded-xl bg-(--distributed-systems-tint) px-3 py-1 text-sm font-extrabold text-(--distributed-systems-line) motion-safe:animate-play-pop"
              style={{ boxShadow: "0 4px 0 var(--distributed-systems-left)" }}
            >
              {kicker}
            </p>
          )}
          <h1 className="text-3xl font-extrabold tracking-[-0.03em] lg:text-[48px] lg:leading-[1.05]">
            {attempt.answered === 0
              ? "No answers this time"
              : scored !== null
                ? `${String(scored.points)} points`
                : `${String(attempt.correct)} of ${String(attempt.answered)} correct`}
          </h1>
          <p className="text-ink-muted lg:text-[17px]">
            {attempt.review
              ? "Review"
              : game
                ? attempt.title
                : checkpoint === null
                  ? `Test yourself · ${attempt.title}`
                  : `Checkpoint · ${attempt.title}`}
          </p>
          {attempt.answered === 0 ? null : (
            <dl className="mt-3 grid w-full grid-cols-3 divide-x divide-hairline rounded-2xl bg-well py-3 text-center lg:max-w-[26rem]">
              {stats.map((s) => (
                <div key={s.label} className="flex flex-col-reverse px-2">
                  <dt className="text-xs text-ink-muted lg:text-[13px]">
                    {s.label}
                  </dt>
                  <dd className="text-xl font-bold tabular-nums lg:text-[26px] lg:tracking-[-0.02em]">
                    {s.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-4 flex w-full flex-col gap-2 lg:w-auto lg:flex-row lg:flex-wrap lg:items-center lg:gap-2.5">
            {checkpoint === null || checkpoint.passed ? null : (
              <form
                action={
                  checkpoint.at.kind === "path"
                    ? startCheckpointAction
                    : startBookCheckpointAction
                }
              >
                {checkpoint.at.kind === "path" ? (
                  <input
                    type="hidden"
                    name="sectionId"
                    value={checkpoint.at.sectionId}
                  />
                ) : (
                  <input
                    type="hidden"
                    name="chapterId"
                    value={checkpoint.at.chapterId}
                  />
                )}
                <input
                  type="hidden"
                  name="back"
                  value={checkpointHome(checkpoint.at)}
                />
                <button
                  type="submit"
                  className={`${PRIMARY} w-full cursor-pointer lg:w-auto`}
                >
                  Try again
                </button>
              </form>
            )}
            {/* ADR-0058: an article's quiz is always on offer, so it can be taken
            again straight from its results. */}
            {itemId === null ? null : (
              <StartQuiz
                itemId={itemId}
                back={`/quiz/${attemptId}/results`}
                className={`${PRIMARY} w-full lg:w-auto`}
              >
                Quiz me again
              </StartQuiz>
            )}
            <a
              href={back.href}
              className={
                itemId === null && (checkpoint === null || checkpoint.passed)
                  ? PRIMARY
                  : "inline-flex h-12 items-center justify-center rounded-full border-[1.5px] border-hairline-strong px-6 font-semibold"
              }
            >
              {back.label}
            </a>
          </div>
        </div>
      </header>

      {checkpoint === null ? null : checkpoint.passed ? (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-[20px] bg-go-soft px-5 py-4"
        >
          <p className="font-semibold">
            {checkpoint.at.kind === "book"
              ? checkpoint.concepts.length === 0
                ? "Passed."
                : `Passed: ${checkpoint.concepts.join(", ")} practiced.`
              : checkpoint.next === null
                ? "Passed. That's the whole path."
                : `Passed: ${checkpoint.next.join(", ")} unlocked.`}
          </p>
          {/* Owner, 2026-10-28: a pass's misses go to review too; say which. */}
          {checkpoint.missed.length === 0 ? null : (
            <p className="text-sm">
              In your review queue now: {checkpoint.missed.join(", ")}.
            </p>
          )}
        </div>
      ) : (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-[20px] bg-well px-5 py-4"
        >
          <p className="font-semibold">
            Not yet: {checkpoint.passMark} of {checkpoint.size} needed.
          </p>
          {checkpoint.missed.length === 0 ? null : (
            <p className="text-sm">
              In your review queue now: {checkpoint.missed.join(", ")}.
            </p>
          )}
        </div>
      )}

      {/* Q-P3-07: the streak after today's challenge, and a freeze once earned. */}
      {daily === null ? null : (
        <div className="flex flex-col items-center gap-3 lg:flex-row lg:justify-center">
          <p
            role="status"
            className="rounded-2xl bg-well px-5 py-3 text-center"
          >
            <span className="font-semibold">
              {daily.streak.days === 1
                ? "1-day streak"
                : `${String(daily.streak.days)}-day streak`}
            </span>
            {daily.streak.freezes > 0 ? " · a freeze held" : null}
          </p>
          {/* P3-W13-S06 (§6.3): the result shares as a card that shows no question. */}
          <ShareButton shareId={daily.shareId} />
        </div>
      )}

      {attempt.concepts.length === 0 && !hasFollowUps ? null : (
        <div
          className={`flex flex-col gap-5 lg:grid lg:items-start lg:gap-6 ${hasFollowUps && attempt.concepts.length > 0 ? "lg:grid-cols-2" : ""}`}
        >
          {attempt.concepts.length === 0 ? null : (
            <section
              className="flex flex-col gap-3 rounded-[24px] border border-hairline bg-card p-5 motion-safe:animate-step-in lg:p-6"
              style={{ animationDelay: "120ms" }}
            >
              <h2 className="font-bold lg:text-section">
                Concepts in this round
              </h2>
              <ul className="flex flex-col gap-2">
                {attempt.concepts.map((c) => (
                  <li
                    key={c.name}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-well px-4 py-3"
                  >
                    <span className="font-semibold">{c.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${CHIP[c.state ?? "unseen"]}`}
                    >
                      {c.state === null ? "Unseen" : STATE_WORDS[c.state]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!hasFollowUps ? null : (
            <div
              className="flex flex-col gap-4 motion-safe:animate-step-in"
              style={{ animationDelay: "200ms" }}
            >
              {/* P3-W13-S04 (C-27, AI-3): each estimate against the real answer, and
            where it comes from. */}
              {estimates.length === 0 ? null : (
                <ol className="flex flex-col gap-2">
                  {estimates.map((a) => (
                    <li
                      key={a.questionId}
                      className="flex flex-col gap-1 rounded-[20px] border border-hairline bg-card px-5 py-4"
                    >
                      <p className="font-semibold">
                        {a.stem}
                        {a.aiDrafted ? <AiDrafted /> : null}
                      </p>
                      <p className="text-sm">
                        Your guess {amount(a.guess, a.unit)} · Answer{" "}
                        {amount(a.answer, a.unit)}
                      </p>
                      <p className="text-sm font-semibold">
                        {verdict(a.score)}: {points(a.score)} points
                      </p>
                      {a.source === null ? null : (
                        <SourceAnchor
                          link={link(a.source)}
                          className="text-sm text-ink-muted underline underline-offset-2"
                        />
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {/* §6.1: what a game missed goes back to reading. The in-app reader is
            for accounts (ADR-0029), so a guest opens the publisher's page. */}
              {readAgain.length === 0 ? null : (
                <section className="flex flex-col gap-3 rounded-[24px] border border-hairline bg-card p-5 lg:p-6">
                  <h2 className="font-bold lg:text-section">Read again</h2>
                  <ul className="flex flex-col gap-2">
                    {readAgain.map((l) => (
                      <li key={l.href}>
                        <SourceAnchor
                          link={l}
                          className="block rounded-2xl bg-well px-4 py-3 font-semibold hover:bg-track"
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

const PRIMARY =
  "inline-flex h-12 items-center justify-center rounded-full border border-[color:light-dark(transparent,var(--hairline-strong))] bg-[color:light-dark(var(--ink),#000)] px-6 font-semibold text-[color:light-dark(var(--page),#fff)]";

// Each state in its own colours; the word is always there too (never colour alone).
const CHIP: Record<LearnerState | "unseen", string> = {
  unseen: "bg-track text-ink-muted",
  explored: "bg-(--databases-tint) text-(--databases-line)",
  practiced: "bg-select/15 text-select",
  mastered: "bg-go/15 text-go-text",
  due_for_review: "bg-(--software-design-tint) text-(--software-design-line)",
};
