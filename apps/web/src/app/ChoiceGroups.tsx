import type { Topic } from "@interval/db";
import type { CSSProperties, InputHTMLAttributes, ReactNode } from "react";
import { GOAL_TEXT, LEVEL_NAMES, TOPIC_NAMES } from "../server/choice-names";
import { GOALS, LEVELS, LIVE_GOALS, TOPICS } from "../server/ports";

type Goal = (typeof GOALS)[number];

const isLive = (goal: Goal) => LIVE_GOALS.some((live) => live === goal);

// Onboarding's three groups of choices (§5A, C-21, ADR-0015), one step at a time; they
// start empty. Profile's Preferences draws its own (owner, 2026-12-03).

// A small mark per topic family for the option tiles; decorative.
function Glyph({ topic }: { topic: Topic }) {
  const ink = `var(--${topic}-right)`;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 lg:size-8">
      {topic === "system-design" ? (
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill={ink} />
      ) : topic === "databases" ? (
        <>
          <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6z" fill={ink} />
          <ellipse cx="12" cy="6" rx="7" ry="3" fill={ink} opacity="0.6" />
        </>
      ) : topic === "software-design" ? (
        <>
          <rect x="4" y="3" width="16" height="6" rx="1.5" fill={ink} />
          <rect
            x="5"
            y="4"
            width="14"
            height="16"
            rx="1.5"
            fill="none"
            stroke={ink}
            strokeWidth="2"
          />
          <path d="M8 14h8" stroke={ink} strokeWidth="2" />
        </>
      ) : topic === "distributed-systems" ? (
        <g fill={ink} stroke={ink} strokeWidth="2">
          <path d="M7 7l10 0M7 7l5 10M17 7l-5 10" fill="none" />
          <circle cx="7" cy="7" r="3" />
          <circle cx="17" cy="7" r="3" />
          <circle cx="12" cy="17" r="3" />
        </g>
      ) : (
        <path
          d="M9 6l-6 6 6 6M15 6l6 6-6 6"
          fill="none"
          stroke={ink}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

// The web design's goal pictures (2026-11): a block, a database, a book, a stopwatch, in
// three tones of the goal's topic family. Wide screens only; decorative.
function GoalArt({ goal, topic }: { goal: Goal; topic: Topic }) {
  const c = (role: string) => `var(--${topic}-${role})`;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      className="hidden size-[44px] lg:block"
    >
      {goal === "system-design-interviews" ? (
        <>
          <path d="M20 6 32 12 20 18 8 12z" fill={c("top")} />
          <path d="M8 12 20 18v14L8 26z" fill={c("left")} />
          <path d="M20 18 32 12v14L20 32z" fill={c("right")} />
        </>
      ) : goal === "stack-i-use" ? (
        <>
          <path d="M9 11v18a11 4 0 0 0 22 0V11z" fill={c("left")} />
          <ellipse cx="20" cy="11" rx="11" ry="4" fill={c("top")} />
        </>
      ) : goal === "finish-that-book" ? (
        <>
          <path d="M20 12c-4-3-9-3-13-1v18c4-2 9-2 13 1z" fill={c("top")} />
          <path d="M20 12c4-3 9-3 13-1v18c-4-2-9-2-13 1z" fill={c("left")} />
        </>
      ) : (
        <>
          <circle cx="20" cy="22" r="12" fill={c("top")} />
          <path d="M20 22V13a9 9 0 0 1 7.8 4.5z" fill={c("left")} />
          <rect x="17" y="5" width="6" height="4" rx="1.5" fill={c("right")} />
        </>
      )}
    </svg>
  );
}

// One choice as a full-width card. The whole card is the label; the real input stays
// focusable for keyboards and screen readers, so the card shows its focus ring.
function Option({
  input,
  title,
  detail,
  topic,
  art,
  note,
  rank,
}: {
  input: InputHTMLAttributes<HTMLInputElement> & {
    type: "checkbox" | "radio";
    name: string;
    value: string;
  };
  title: string;
  detail?: string;
  topic?: Topic;
  // The wide screens' picture in place of the topic mark (goals).
  art?: ReactNode;
  note?: string | undefined;
  // A level's place, drawn as that many of three bars.
  rank?: number;
}) {
  // The pick's colours: its topic family's, or the select blue. The edge and tick take
  // the darker line tone (3:1 on the page, WCAG 1.4.11); the wash and burst, the bright one.
  const tone = topic === undefined ? "var(--select)" : `var(--${topic}-line)`;
  const wash = topic === undefined ? "var(--select)" : `var(--${topic}-left)`;
  return (
    // Wide screens (web design, 2026-11): a pictured choice is a tile in a two-column grid,
    // its tick in the corner; the selected one is drawn with a heavier select edge. The
    // living plan (owner, 2026-12-04): tiles lift on hover, and a pick washes the tile in
    // its colour with a burst.
    <label
      style={{ "--tone": tone, "--wash": wash } as CSSProperties}
      className={`group relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-2xl border border-hairline bg-page/60 p-4 backdrop-blur-sm motion-safe:transition motion-safe:duration-300 motion-safe:ease-out hover:border-hairline-strong hover:shadow-card has-checked:border-(--tone) has-focus-visible:ring-2 has-focus-visible:ring-select has-disabled:cursor-not-allowed has-disabled:opacity-50 motion-safe:hover:-translate-y-1 lg:has-checked:not-has-focus-visible:ring-1 lg:has-checked:not-has-focus-visible:ring-(--tone) ${topic === undefined ? "lg:py-[15px]" : "lg:flex-col lg:items-start lg:rounded-[20px] lg:p-6"}`}
    >
      <input
        {...input}
        data-label={title}
        data-tone={topic}
        className="sr-only"
      />
      {/* The pick's wash and burst; decorative. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_0%,color-mix(in_oklab,var(--wash)_26%,transparent),transparent_65%)] opacity-0 transition-opacity duration-500 group-has-checked:opacity-100"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-10 hidden size-24 -translate-y-1/2 rounded-full border-2 border-(--wash) opacity-0 motion-safe:group-has-checked:block motion-safe:group-has-checked:animate-pick-burst"
      />
      {topic === undefined ? null : (
        <span
          className="relative flex size-12 shrink-0 items-center justify-center rounded-xl transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-safe:group-hover:-rotate-6 motion-safe:group-has-checked:scale-110 motion-safe:group-has-checked:-rotate-3 lg:size-16 lg:rounded-[18px]"
          style={{ background: `var(--${topic}-tint)` }}
        >
          {art === undefined ? (
            <Glyph topic={topic} />
          ) : (
            <>
              <span className="flex lg:hidden">
                <Glyph topic={topic} />
              </span>
              {art}
            </>
          )}
        </span>
      )}
      {rank === undefined ? null : (
        <span
          aria-hidden="true"
          className="relative flex h-6 shrink-0 items-end gap-[3px]"
        >
          {[1, 2, 3].map((bar) => (
            <span
              key={bar}
              style={{ height: `${String(8 + bar * 5)}px` }}
              className={`w-1.5 rounded-full transition-colors duration-300 ${bar <= rank ? "bg-ink-muted group-has-checked:bg-(--tone)" : "bg-track"}`}
            />
          ))}
        </span>
      )}
      <span
        className={`relative min-w-0 flex-1 ${topic === undefined ? "" : "lg:mt-2 lg:pr-8"}`}
      >
        <span className="block font-semibold lg:text-[18px] lg:tracking-[-0.01em]">
          {title}
        </span>
        {detail === undefined ? null : (
          <span className="block text-ink-muted lg:mt-1 lg:text-sm">
            {detail}
          </span>
        )}
      </span>
      {note === undefined ? null : (
        <span className="relative shrink-0 rounded-full bg-track px-2 py-0.5 text-xs font-semibold text-ink-muted">
          {note}
        </span>
      )}
      <span
        aria-hidden="true"
        className={`relative hidden size-6 shrink-0 items-center justify-center rounded-full bg-(--tone) text-page group-has-checked:flex motion-safe:group-has-checked:animate-play-pop ${topic === undefined ? "" : "lg:absolute lg:top-4 lg:right-4"}`}
      >
        <svg viewBox="0 0 24 24" className="size-4">
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </label>
  );
}

const OPTIONS = "flex flex-col gap-3 lg:gap-2";
// Pictured choices sit two to a row on wide screens (web design).
const TILES = "flex flex-col gap-3 lg:grid lg:grid-cols-2";

export function GoalChoices() {
  return (
    <div className={TILES}>
      {GOALS.map((goal) => {
        const [title, detail, topic] = GOAL_TEXT[goal];
        const live = isLive(goal);
        return (
          <Option
            key={goal}
            input={{
              type: "checkbox",
              name: "goal",
              value: goal,
              disabled: !live,
            }}
            title={title}
            detail={detail}
            topic={topic}
            art={<GoalArt goal={goal} topic={topic} />}
            note={live ? undefined : "Coming soon"}
          />
        );
      })}
    </div>
  );
}

// ADR-0049: only the offered topics (offeredTopics), in display order.
export function TopicChoices({ offered }: { offered: readonly Topic[] }) {
  return (
    <div className={TILES}>
      {TOPICS.filter((t) => offered.includes(t)).map((topic) => (
        <Option
          key={topic}
          input={{
            type: "checkbox",
            name: "topic",
            value: topic,
          }}
          title={TOPIC_NAMES[topic]}
          topic={topic}
        />
      ))}
    </div>
  );
}

export function LevelChoices() {
  return (
    <div className={OPTIONS}>
      {LEVELS.map((level, i) => (
        <Option
          key={level}
          input={{
            type: "radio",
            name: "level",
            value: level,
            required: true,
          }}
          title={LEVEL_NAMES[level]}
          rank={i + 1}
        />
      ))}
    </div>
  );
}
