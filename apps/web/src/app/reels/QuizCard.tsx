"use client";

import { ReelAnswerResult, ReelQuizResponse } from "@interval/api-client";
import type {
  ReelAnswerBody,
  ReelQuestion,
  ReelQuizBody,
} from "@interval/api-client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AiBox } from "../ui/AiBox";
import { AiDrafted } from "../ui/AiDrafted";
import { Card } from "../ui/Card";
import { postJson } from "./post";

type State =
  | { at: "waiting" }
  | { at: "failed" }
  | { at: "asking"; question: ReelQuestion }
  | { at: "sending"; question: ReelQuestion; chosen: number }
  | {
      at: "answered";
      question: ReelQuestion;
      chosen: number;
      result: ReelAnswerResult;
    }
  | { at: "unsent"; question: ReelQuestion };

// The quiz card closing a window of reels (ADR-0064): asked for when it comes into
// view, after the window's last views are in, so the server knows what was watched.
// No question (nothing qualified, or only questions already answered right): `onNone`,
// and the feed drops the card.
export function QuizCard({
  session,
  slot,
  slugs,
  active,
  viewsSent,
  onNone,
}: {
  session: string;
  slot: number;
  slugs: string[];
  active: boolean;
  viewsSent: () => Promise<unknown>;
  onNone: (slot: number) => void;
}) {
  const [state, setState] = useState<State>({ at: "waiting" });
  const waiting = state.at === "waiting";

  useEffect(() => {
    if (!active || !waiting) return;
    let gone = false;
    const body: ReelQuizBody = { session, slot, slugs };
    viewsSent()
      .then(() => postJson("/api/reels/quiz", body))
      .then(async (res) => ReelQuizResponse.parse(await res.json()))
      .then(
        ({ question }) => {
          if (gone) return;
          if (question === null) onNone(slot);
          else setState({ at: "asking", question });
        },
        (e: unknown) => {
          console.error("reel quiz", slot, e);
          if (!gone) setState({ at: "failed" });
        },
      );
    return () => {
      gone = true;
    };
  }, [active, waiting, session, slot, slugs, viewsSent, onNone]);

  const answer = (question: ReelQuestion, chosen: number) => {
    setState({ at: "sending", question, chosen });
    const body: ReelAnswerBody = { session, slot, key: question.key, chosen };
    postJson("/api/reels/answer", body)
      .then(async (res) => ReelAnswerResult.parse(await res.json()))
      .then(
        (result) => {
          setState({ at: "answered", question, chosen, result });
        },
        (e: unknown) => {
          console.error("reel quiz answer", slot, e);
          setState({ at: "unsent", question });
        },
      );
  };

  if (state.at === "waiting")
    return (
      <Shell>
        <p role="status" className="p-5 text-ink-muted">
          Picking a question from what you watched…
        </p>
      </Shell>
    );
  if (state.at === "failed")
    return (
      <Shell>
        <div className="flex flex-col items-start gap-3 p-5">
          <p role="alert">The quiz didn&apos;t load.</p>
          <button
            type="button"
            className="rounded-full border border-hairline bg-page px-4 py-2 text-sm font-semibold"
            onClick={() => {
              setState({ at: "waiting" });
            }}
          >
            Try again
          </button>
        </div>
      </Shell>
    );

  const { question } = state;
  const result = state.at === "answered" ? state.result : null;
  const chosen =
    state.at === "answered" || state.at === "sending" ? state.chosen : null;
  return (
    <Shell>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <p className="text-[13px] font-medium text-ink-muted">
            From {question.conceptName}
          </p>
          <h2 className="mt-1 text-[19px] leading-tight font-semibold tracking-[-0.02em]">
            {question.stem}
            <AiDrafted />
          </h2>
          {/* AI-3: the source line the question rests on. */}
          {question.citation === "" ? null : (
            <blockquote className="mt-2 border-l-2 border-hairline pl-3 text-[13px] text-ink-muted">
              &ldquo;{question.citation}&rdquo;
            </blockquote>
          )}
        </div>
        <ol className="flex flex-col gap-1.5">
          {question.options.map((option, i) => {
            const right = result !== null && i === result.correctOption;
            const wrong = result !== null && i === chosen && !result.correct;
            return (
              <li key={i}>
                <button
                  type="button"
                  disabled={state.at !== "asking" && state.at !== "unsent"}
                  aria-pressed={chosen === i}
                  onClick={() => {
                    answer(question, i);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left disabled:cursor-default ${right ? "border-go" : wrong ? "border-wrong" : "border-hairline"} bg-(--review-tint)`}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-card text-xs font-bold text-(--review-line)"
                  >
                    {i + 1}
                  </span>
                  <span className="flex-1 text-sm font-semibold">{option}</span>
                  {right ? (
                    <span className="text-xs font-semibold text-go">
                      Correct answer
                    </span>
                  ) : wrong ? (
                    <span className="text-xs font-semibold text-wrong">
                      Your answer
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
        {state.at === "unsent" ? (
          <p role="alert" className="text-sm text-wrong">
            Your answer didn&apos;t send. Pick again.
          </p>
        ) : null}
        {result === null ? null : (
          <div role="status" className="flex flex-col gap-2">
            <p className="font-semibold">
              {result.correct ? "Right." : "Not quite."}
            </p>
            {result.explain === "" ? null : <AiBox>{result.explain}</AiBox>}
            <p className="text-[13px] text-ink-muted">Swipe on for more.</p>
          </div>
        )}
      </div>
    </Shell>
  );
}

// The quiz card in the review family's look (ReviewCard): a gradient band, then the
// question and its option tiles.
function Shell({ children }: { children: ReactNode }) {
  return (
    <article
      aria-label="Quiz"
      className="flex h-full items-center justify-center px-4"
    >
      <Card className="w-full max-w-[380px] overflow-hidden border-(--review-top)">
        <div
          className="flex h-14 items-center px-4"
          style={{
            background:
              "linear-gradient(135deg, var(--review-left), var(--review-right))",
          }}
        >
          <span className="flex h-6 items-center rounded-full bg-white/18 px-2.5 text-xs font-semibold text-white">
            Quick quiz
          </span>
        </div>
        {children}
      </Card>
    </article>
  );
}
