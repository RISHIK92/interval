"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Topic } from "@interval/db";
import { TOPICS } from "../../server/ports";
import { Button } from "../ui/Button";

// plan: the step's name in the wide screens' "Your plan so far" list.
// accent: the title's closing words, drawn in the gradient.
export type Step = {
  title: string;
  accent?: string;
  subtitle?: string;
  plan: string;
  fields: ReactNode;
};

const tick = (className: string) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

// One step at a time (wireframe screen 1), inside the one onboarding form: hidden steps
// keep their inputs in the DOM so every choice posts together at the end. Wide screens
// (web design, 2026-11) add a header with the wordmark, a footer with Back, and the plan
// so far beside the step, filled in from the answers as they are picked.
export function OnboardingSteps({
  steps,
  start,
  alert,
}: {
  steps: Step[];
  start: number;
  alert: string | null;
}) {
  const [step, setStep] = useState(start);
  // Each step's picked options, by their visible names.
  const [picked, setPicked] = useState<string[][]>(() => steps.map(() => []));
  // The topic families of every pick, in order, for the backdrop's colours.
  const [tones, setTones] = useState<Topic[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const sync = () => {
    const el = root.current;
    if (el === null) return;
    setTones([
      ...new Set(
        [...el.querySelectorAll<HTMLInputElement>("input:checked")].flatMap(
          (input) => TOPICS.find((t) => t === input.dataset["tone"]) ?? [],
        ),
      ),
    ]);
    setPicked(
      steps.map((_, i) =>
        [
          ...el.querySelectorAll<HTMLInputElement>(
            `[data-step="${String(i)}"] input:checked`,
          ),
        ].map((input) => input.dataset["label"] ?? input.value),
      ),
    );
  };
  // The browser may restore checked inputs (back button) without a change event.
  useEffect(sync, [steps]);
  const answered = picked.map((names) => names.length > 0);
  const last = step === steps.length - 1;
  const back = () => {
    setStep(step - 1);
  };
  // The account plus each answered step, of the plan's rows.
  const ready = Math.round(
    ((1 + answered.filter(Boolean).length) / (steps.length + 1)) * 100,
  );
  const glow = [...tones, ...DEFAULT_TONES].slice(0, 3);
  return (
    <div
      ref={root}
      onChange={sync}
      className="relative isolate flex min-h-dvh flex-col"
    >
      <Aurora tones={glow} lit={tones.length > 0} />
      <div className="flex items-center gap-3 lg:gap-5 lg:border-b lg:border-hairline lg:px-7 lg:py-[18px]">
        <span className="hidden flex-1 items-center gap-2.5 text-[22px] font-bold tracking-[-0.03em] lg:flex">
          <span
            aria-hidden="true"
            className="flex size-[30px] items-center justify-center gap-[3px] rounded-[9px] bg-ink"
          >
            <span className="h-3.5 w-1 rounded-sm bg-page" />
            <span className="mb-2 size-1.5 self-end rounded-full bg-go" />
          </span>
          Interval
        </span>
        <button
          type="button"
          aria-label="Back"
          onClick={back}
          className={`flex size-10 shrink-0 items-center justify-center rounded-full border border-hairline lg:hidden ${step === 0 ? "invisible" : ""}`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="flex flex-1 items-center gap-3 lg:max-w-[420px] lg:basis-[420px]">
          <div className="flex flex-1 gap-1.5 lg:gap-1">
            {/* Wide screens count the account as the plan's first step, as the list does. */}
            <span className="hidden h-2 flex-1 rounded bg-go lg:block" />
            {steps.map((s, i) => (
              <span
                key={s.title}
                className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-track lg:h-2 lg:rounded"
              >
                <span
                  className={`absolute inset-y-0 left-0 rounded-[inherit] bg-go shadow-[0_0_12px_var(--go)] motion-safe:transition-[width] motion-safe:duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${i <= step ? "w-full" : "w-0"}`}
                />
              </span>
            ))}
          </div>
          <span className="text-numbers text-ink-muted lg:text-[13px] lg:font-semibold">
            <span className="lg:hidden">
              {Math.round(((step + 1) / steps.length) * 100)}%
            </span>
            <span className="hidden lg:inline">
              {Math.round(((step + 2) / (steps.length + 1)) * 100)}%
            </span>
          </span>
        </div>
        <span aria-hidden="true" className="hidden flex-1 lg:block" />
      </div>
      <div className="flex flex-1 flex-col lg:flex-row">
        <div className="flex flex-1 flex-col lg:px-12 lg:py-10">
          <div className="flex flex-1 flex-col lg:mx-auto lg:w-full lg:max-w-[640px]">
            {step === 0 ? (
              <p className="mt-6 self-start rounded-full bg-go/15 px-3 py-1 text-sm font-semibold text-go-text lg:mt-0 lg:flex lg:h-7 lg:items-center lg:gap-1.5 lg:pl-2.5 lg:text-[13px]">
                {/* Phones keep the text tick; wide screens draw it. */}
                <span className="lg:hidden">✓ </span>
                {tick("hidden size-3.5 lg:block")}
                Account created
              </p>
            ) : null}
            {steps.map((s, i) => (
              <fieldset
                key={s.title}
                data-step={i}
                hidden={i !== step}
                aria-labelledby={`step-${String(i)}`}
                className="mt-4 motion-safe:animate-step-in lg:mb-6"
              >
                <p className="text-[13px] font-semibold tracking-[0.14em] text-ink-muted uppercase">
                  Question {i + 1} of {steps.length}
                </p>
                <h1
                  id={`step-${String(i)}`}
                  className="mt-2 text-display lg:text-[56px] lg:leading-[1.02] lg:font-extrabold lg:tracking-[-0.045em]"
                >
                  <Title title={s.title} accent={s.accent} />
                </h1>
                {s.subtitle === undefined ? null : (
                  <p className="mt-2 text-ink-muted lg:text-[17px] lg:text-ink-soft">
                    {s.subtitle}
                  </p>
                )}
                {alert !== null && i === start ? (
                  <p role="alert" className="mt-3 text-wrong">
                    {alert}
                  </p>
                ) : null}
                <div className="mt-6">{s.fields}</div>
              </fieldset>
            ))}
            <div className="sticky bottom-0 mt-auto bg-page/80 pt-4 pb-6 backdrop-blur-md lg:bg-transparent lg:backdrop-blur-none lg:static lg:flex lg:items-center lg:gap-2.5 lg:border-t lg:border-hairline lg:pt-5 lg:pb-0">
              <button
                type="button"
                onClick={back}
                className={`hidden h-12 items-center gap-2 rounded-full border-[1.5px] border-hairline-strong px-[18px] text-[15px] font-semibold lg:flex ${step === 0 ? "invisible" : ""}`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
                Back
              </button>
              <span className="hidden flex-1 lg:block" />
              <Button
                // Continue never submits, so a step can't be skipped with Enter either.
                type={last ? "submit" : "button"}
                // The last step submits everything, so it waits for every step's answer.
                disabled={
                  last ? !answered.every(Boolean) : answered[step] !== true
                }
                onClick={
                  last
                    ? undefined
                    : () => {
                        setStep(step + 1);
                      }
                }
                className="group/go w-full gap-2 transition duration-300 enabled:shadow-[0_10px_34px_-8px_var(--select)] motion-safe:enabled:hover:scale-[1.03] lg:h-[56px] lg:w-auto lg:px-8 lg:text-[17px]"
              >
                {last ? "Show my feed" : "Continue"}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-4 transition-transform motion-safe:group-enabled/go:group-hover/go:translate-x-1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </Button>
            </div>
          </div>
        </div>
        <aside
          aria-label="Your plan so far"
          className="hidden px-8 py-10 lg:flex lg:w-[360px] lg:shrink-0 lg:border-l lg:border-hairline lg:bg-well/40 lg:backdrop-blur-xl"
        >
          {/* The living plan (owner, 2026-12-04): a card that builds itself from the
              answers, its edge in the picked colours. */}
          <div
            className="sticky top-10 w-full self-start rounded-[28px] p-px shadow-card"
            style={{
              background: `linear-gradient(140deg, ${glow.map(toneColor).join(", ")})`,
            }}
          >
            <div className="flex flex-col gap-[18px] rounded-[27px] bg-page/90 p-6 backdrop-blur-xl">
              <div>
                <p className="text-[13px] font-semibold text-ink-muted">
                  Your plan so far
                </p>
                <p className="mt-0.5 text-xl font-bold tracking-[-0.015em]">
                  It fills in as you answer
                </p>
              </div>
              <ol className="flex flex-col">
                <PlanRow state="done" number={1} name="Account created" />
                {steps.map((s, i) => (
                  <PlanRow
                    key={s.title}
                    state={i < step ? "done" : i === step ? "current" : "later"}
                    number={i + 2}
                    name={s.plan}
                    answers={picked[i] ?? []}
                  />
                ))}
              </ol>
              <div className="border-t border-hairline pt-4">
                <div className="flex items-baseline justify-between text-[13px] font-semibold">
                  <span className="text-ink-muted">
                    {ready === 100
                      ? "Ready: your first feed is next"
                      : "Your feed"}
                  </span>
                  <span className="text-numbers">{ready}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-track">
                  <div
                    className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      width: `${String(ready)}%`,
                      background: `linear-gradient(90deg, ${glow.map(toneColor).join(", ")})`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function PlanRow({
  state,
  number,
  name,
  answers = [],
}: {
  state: "done" | "current" | "later";
  number: number;
  name: string;
  answers?: string[];
}) {
  const dot =
    state === "done"
      ? "bg-go text-page"
      : state === "current"
        ? "border-2 border-select bg-select/10 text-ink shadow-[0_0_0_6px_color-mix(in_oklab,var(--select)_14%,transparent)] motion-safe:animate-glow"
        : "border-[1.5px] border-hairline-strong text-ink-muted";
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span
        className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold tabular-nums ${dot}`}
      >
        {state === "done" ? (
          <span className="flex motion-safe:animate-play-pop">
            {tick("size-3.5")}
          </span>
        ) : (
          number
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span
          className={`text-[15px] ${state === "later" ? "font-medium text-ink-muted" : "font-semibold"}`}
        >
          {name}
        </span>
        {answers.length === 0 ? null : (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {answers.map((answer) => (
              <span
                key={answer}
                className="rounded-full border border-hairline bg-well px-2.5 py-0.5 text-[12px] font-medium text-ink-soft motion-safe:animate-play-pop"
              >
                {answer}
              </span>
            ))}
          </span>
        )}
      </span>
    </li>
  );
}

// Before any pick the backdrop glows in the select blue, the go green and system
// design's orange; picks take their place.
const DEFAULT_TONES: Tone[] = ["select", "go", "system-design"];
type Tone = Topic | "select" | "go";
const toneColor = (tone: Tone) =>
  tone === "select" || tone === "go" ? `var(--${tone})` : `var(--${tone}-left)`;

// Decorative: three slow blurred lights behind the page, brighter once something is
// picked. Still under reduced motion.
function Aurora({ tones, lit }: { tones: Tone[]; lit: boolean }) {
  const spots = [
    "-top-40 -left-32 size-[560px]",
    "top-1/3 -right-40 size-[520px]",
    "-bottom-48 left-1/4 size-[480px]",
  ];
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden transition-opacity duration-1000 ${lit ? "opacity-60" : "opacity-35"}`}
    >
      {spots.map((spot, i) => (
        <div
          key={spot}
          className={`absolute rounded-full blur-[110px] transition-colors duration-1000 motion-safe:animate-aurora ${spot}`}
          // Inline: the animate class's shorthand would reset a class-set delay.
          style={{
            background: toneColor(tones[i] ?? "select"),
            animationDelay: `${String(i * -6)}s`,
          }}
        />
      ))}
      {/* A fine grid over the glow. */}
      <div className="absolute inset-0 bg-[linear-gradient(var(--hairline)_1px,transparent_1px),linear-gradient(90deg,var(--hairline)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_at_40%_30%,black,transparent_75%)] bg-[size:48px_48px] opacity-40" />
    </div>
  );
}

// The title, its closing words in the gradient; the text reads the same either way.
function Title({
  title,
  accent,
}: {
  title: string;
  accent?: string | undefined;
}) {
  if (accent === undefined || !title.endsWith(accent)) return title;
  return (
    <>
      {title.slice(0, title.length - accent.length)}
      <span className="bg-[linear-gradient(100deg,var(--system-design-line),var(--select)_55%,var(--databases-line))] bg-clip-text text-transparent forced-colors:text-current">
        {accent}
      </span>
    </>
  );
}
