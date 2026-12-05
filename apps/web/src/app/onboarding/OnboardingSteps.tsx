"use client";

import type { Topic } from "@interval/db";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { TOPICS } from "../../server/ports";
import { Button } from "../ui/Button";
import { SkipNudge } from "./SkipNudge";

// plan: the step's name in the header's steps. accent: the title's closing words, set
// on a sticker in the step's topic colours.
export type Step = {
  title: string;
  accent?: string;
  // The accent on a line of its own.
  accentOwnLine?: boolean;
  tone: Topic;
  // An earlier step whose picks this one shows above its question, under a label.
  recap?: { plan: string; label: string };
  // A step with nothing to pick (GitHub, owner 2026-12-04): skippable; done once
  // what it asks for is in place.
  done?: boolean;
  // A skippable step's card, shown in place of skipping (owner, 2026-12-05); it skips
  // on or stays through SkipNudge.
  nudge?: ReactNode;
  subtitle?: string;
  plan: string;
  fields: ReactNode;
};

// The tray shows this many picks, then a count of the rest.
const TRAY = 5;

// One pick, as the tray shows it.
type Pick = { label: string; tone: Topic | null };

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
// keep their inputs in the DOM so every choice posts together at the end. The centred
// stage (owner, 2026-12-04: "fun and crazy", solid brand colours, no gradients): the
// question large in the middle, the choices as colour-block cards, and every pick so
// far collected as stickers in a tray beside Continue.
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
  const [nudging, setNudging] = useState(false);
  // Each step's picks, by their visible names.
  const [picked, setPicked] = useState<Pick[][]>(() => steps.map(() => []));
  const root = useRef<HTMLDivElement>(null);
  const sync = () => {
    const el = root.current;
    if (el === null) return;
    setPicked(
      steps.map((_, i) =>
        [
          ...el.querySelectorAll<HTMLInputElement>(
            `[data-step="${String(i)}"] input:checked`,
          ),
        ].map((input) => ({
          label:
            input.dataset["short"] ?? input.dataset["label"] ?? input.value,
          tone: TOPICS.find((t) => t === input.dataset["tone"]) ?? null,
        })),
      ),
    );
  };
  // The browser may restore checked inputs (back button) without a change event.
  useEffect(sync, [steps]);
  // A step with nothing to pick (GitHub) never holds the form back.
  const answered = picked.map(
    (picks, i) => steps[i]?.done !== undefined || picks.length > 0,
  );
  const recapped = (plan: string) =>
    picked[steps.findIndex((s) => s.plan === plan)] ?? [];
  const skip = steps[step]?.done === false;
  const nudge = skip ? steps[step]?.nudge : undefined;
  const last = step === steps.length - 1;
  const back = () => {
    setStep(step - 1);
  };
  const all = picked.flat();
  return (
    <div
      ref={root}
      onChange={sync}
      className="relative isolate flex min-h-dvh flex-col"
    >
      <Floaters />
      {nudge === undefined ? null : (
        <SkipNudge.Provider
          key={step}
          value={{
            open: nudging,
            skip: () => {
              setNudging(false);
              setStep(step + 1);
            },
            stay: () => {
              setNudging(false);
            },
          }}
        >
          {nudge}
        </SkipNudge.Provider>
      )}
      <div className="flex items-center gap-3 lg:gap-5 lg:px-8 lg:py-5">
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
        {/* Phones: a bar per step. Wide screens: the account and each step as a pill. */}
        <div className="flex flex-1 items-center gap-1.5 lg:hidden">
          {steps.map((s, i) => (
            <span
              key={s.title}
              className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-go" : "bg-track"}`}
            />
          ))}
        </div>
        <span className="text-numbers text-ink-muted lg:hidden">
          {Math.round(((step + 1) / steps.length) * 100)}%
        </span>
        <ol className="hidden items-center gap-2 lg:flex">
          <StepPill state="done" name="Account" />
          {steps.map((s, i) => (
            <StepPill
              key={s.title}
              state={i < step ? "done" : i === step ? "current" : "later"}
              number={i + 1}
              name={s.plan}
            />
          ))}
        </ol>
        <span aria-hidden="true" className="hidden flex-1 lg:block" />
      </div>
      <div className="flex flex-1 flex-col lg:px-10 lg:pt-8">
        <div className="flex flex-1 flex-col lg:mx-auto lg:w-full lg:max-w-[1080px]">
          {step === 0 ? (
            <p className="mt-6 self-start rounded-full bg-go/15 px-3 py-1 text-sm font-semibold text-go-text lg:mt-0 lg:flex lg:h-8 lg:items-center lg:gap-1.5 lg:self-center lg:pl-2.5 lg:text-[13px]">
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
              className="mt-4 motion-safe:animate-step-in lg:mt-5 lg:mb-8"
            >
              {s.recap === undefined ||
              recapped(s.recap.plan).length === 0 ? null : (
                <p className="mb-3 flex flex-wrap items-center gap-2 lg:mb-5 lg:justify-center">
                  <span className="text-[13px] font-bold tracking-[0.08em] text-ink-muted uppercase">
                    {s.recap.label}
                  </span>
                  {recapped(s.recap.plan).map((pick, j) => (
                    <Sticker key={pick.label} pick={pick} tilt={j} />
                  ))}
                </p>
              )}
              <h1
                id={`step-${String(i)}`}
                className="text-display lg:mx-auto lg:max-w-[820px] lg:text-center lg:text-[64px] lg:leading-[1.04] lg:font-extrabold lg:tracking-[-0.045em]"
              >
                <Title
                  title={s.title}
                  accent={s.accent}
                  ownLine={s.accentOwnLine === true}
                  tone={s.tone}
                />
              </h1>
              {s.subtitle === undefined ? null : (
                <p className="mt-2 text-ink-muted lg:mt-4 lg:text-center lg:text-lg lg:text-ink-soft">
                  {s.subtitle}
                </p>
              )}
              {alert !== null && i === start ? (
                <p role="alert" className="mt-3 text-wrong lg:text-center">
                  {alert}
                </p>
              ) : null}
              <div className="mt-6 lg:mt-12">{s.fields}</div>
            </fieldset>
          ))}
          <div className="sticky bottom-0 mt-auto bg-page pt-4 pb-6 lg:mb-8 lg:flex lg:items-center lg:gap-4 lg:rounded-[28px] lg:border-2 lg:border-hairline lg:bg-card lg:p-3 lg:pl-5">
            {/* The tray: every pick so far, as stickers in its topic's colours. */}
            <div
              aria-hidden="true"
              className="hidden min-w-0 flex-1 items-center gap-2 overflow-hidden py-1.5 lg:flex"
            >
              <span className="shrink-0 text-[13px] font-bold tracking-[0.08em] text-ink-muted uppercase">
                Your picks
              </span>
              {all.length === 0 ? (
                <span className="text-sm text-ink-muted">
                  Nothing yet, pick one above
                </span>
              ) : (
                // One line: past five picks, a count of the rest.
                all
                  .slice(0, TRAY)
                  .map((pick, i) => (
                    <Sticker key={pick.label} pick={pick} tilt={i} />
                  ))
                  .concat(
                    all.length > TRAY ? (
                      <span
                        key="more"
                        className="shrink-0 rounded-xl bg-well px-3 py-1.5 text-sm font-bold text-ink-soft"
                      >
                        +{all.length - TRAY}
                      </span>
                    ) : (
                      []
                    ),
                  )
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={back}
                className={`hidden h-12 items-center gap-2 rounded-full border-2 border-hairline px-[18px] text-[15px] font-semibold hover:border-hairline-strong ${step === 0 ? "" : "lg:flex"}`}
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
                    : nudge !== undefined
                      ? () => {
                          setNudging(true);
                        }
                      : () => {
                          setStep(step + 1);
                        }
                }
                className="group/go w-full gap-2 lg:h-[52px] lg:w-auto lg:px-7 lg:text-[16px] motion-safe:enabled:active:translate-y-0.5"
              >
                {last ? "Show my feed" : skip ? "Skip for now" : "Continue"}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-4 motion-safe:transition-transform motion-safe:group-enabled/go:group-hover/go:translate-x-1"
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
      </div>
    </div>
  );
}

function StepPill({
  state,
  number,
  name,
}: {
  state: "done" | "current" | "later";
  number?: number;
  name: string;
}) {
  const look =
    state === "done"
      ? "bg-go/15 text-go-text"
      : state === "current"
        ? "bg-ink text-page"
        : "bg-well text-ink-soft";
  return (
    <li
      aria-current={state === "current" ? "step" : undefined}
      className={`flex h-9 items-center gap-2 rounded-full pr-4 pl-1.5 text-sm font-semibold motion-safe:transition-colors ${look}`}
    >
      <span
        className={`flex size-6 items-center justify-center rounded-full text-xs font-bold tabular-nums ${state === "done" ? "bg-go text-page" : state === "current" ? "bg-page text-ink" : "bg-track"}`}
      >
        {state === "done" || number === undefined ? tick("size-3.5") : number}
      </span>
      {name}
    </li>
  );
}

// A pick as a sticker, in its topic family's tint with a mark of its colour; the name
// stays in ink (4.5:1). tilt: its place, so neighbours lean opposite ways.
function Sticker({ pick, tilt }: { pick: Pick; tilt: number }) {
  const family = pick.tone ?? "distributed-systems";
  return (
    <span
      style={{
        background: `var(--${family}-tint)`,
        rotate: `${String(tilt % 2 === 0 ? -2 : 2)}deg`,
      }}
      className="flex shrink-0 items-center gap-1.5 rounded-xl py-1.5 pr-3 pl-2 text-sm font-bold whitespace-nowrap text-ink motion-safe:animate-play-pop"
    >
      <span
        aria-hidden="true"
        className="size-2.5 rounded-[3px]"
        style={{ background: `var(--${family}-left)` }}
      />
      {pick.label}
    </span>
  );
}

// The title, its closing words on a tilted sticker in the step's topic colours; the
// text reads the same either way.
function Title({
  title,
  accent,
  ownLine,
  tone,
}: {
  title: string;
  accent?: string | undefined;
  ownLine: boolean;
  tone: Topic;
}) {
  if (accent === undefined || !title.endsWith(accent)) return title;
  return (
    <>
      {title.slice(0, title.length - accent.length)}
      {ownLine ? <br /> : null}
      <span
        style={{
          background: `var(--${tone}-tint)`,
          color: `var(--${tone}-line)`,
          boxShadow: `0 6px 0 var(--${tone}-left)`,
        }}
        className="inline-block -rotate-2 rounded-2xl px-3 motion-safe:transition-transform motion-safe:duration-300 lg:rounded-[22px] lg:px-4 lg:pb-1 motion-safe:connecting:rotate-2 motion-safe:connecting:scale-105"
      >
        {accent}
      </span>
    </>
  );
}

// Decorative: our isometric cubes, in the topic families' solid faces, bobbing in the
// margins on wide screens. Still under reduced motion.
const FLOATERS: { topic: Topic; spot: string; size: number }[] = [
  { topic: "system-design", spot: "top-24 left-[2.5%]", size: 52 },
  { topic: "databases", spot: "top-[46%] left-[1.5%]", size: 32 },
  { topic: "distributed-systems", spot: "top-28 right-[2.5%]", size: 44 },
  { topic: "software-design", spot: "top-[58%] right-[1.5%]", size: 30 },
  { topic: "backend", spot: "bottom-28 left-[3%]", size: 26 },
];

function Floaters() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden xl:block"
    >
      {FLOATERS.map(({ topic, spot, size }, i) => (
        <svg
          key={topic}
          viewBox="0 0 40 40"
          width={size}
          height={size}
          className={`absolute motion-safe:animate-play-bob ${spot}`}
          style={
            {
              animationDelay: `${String(i * -1.3)}s`,
              "--play-tilt": `${String(i % 2 === 0 ? 8 : -8)}deg`,
            } as CSSProperties
          }
        >
          <path d="M20 4 35 12 20 20 5 12z" fill={`var(--${topic}-top)`} />
          <path d="M5 12 20 20v17L5 29z" fill={`var(--${topic}-left)`} />
          <path d="M20 20 35 12v17L20 37z" fill={`var(--${topic}-right)`} />
        </svg>
      ))}
    </div>
  );
}
