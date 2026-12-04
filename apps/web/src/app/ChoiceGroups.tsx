import type { Topic } from "@interval/db";
import type { CSSProperties, InputHTMLAttributes, ReactNode } from "react";
import { GOAL_TEXT, LEVEL_NAMES, TOPIC_NAMES } from "../server/choice-names";
import { GOALS, LEVELS, LIVE_GOALS, TOPICS } from "../server/ports";

type Goal = (typeof GOALS)[number];

const isLive = (goal: Goal) => LIVE_GOALS.some((live) => live === goal);

// Onboarding's three groups of choices (§5A, C-21, ADR-0015), one step at a time; they
// start empty. Profile's Preferences draws its own (owner, 2026-12-03).

// A mark per topic family for the option tiles, in three tones of its colours like the
// goals' pictures (owner, 2026-12-04: the one-tone marks looked dull beside them);
// decorative.
function Glyph({ topic }: { topic: Topic }) {
  const c = (role: string) => `var(--${topic}-${role})`;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      className="size-7 lg:size-[56px]"
    >
      {topic === "system-design" ? (
        <>
          <path d="M20 5 33 12.5 20 20 7 12.5z" fill={c("top")} />
          <path d="M7 12.5 20 20v15L7 27.5z" fill={c("left")} />
          <path d="M20 20 33 12.5v15L20 35z" fill={c("right")} />
        </>
      ) : topic === "databases" ? (
        <>
          <path d="M9 11v18a11 4 0 0 0 22 0V11z" fill={c("left")} />
          <path
            d="M9 20a11 4 0 0 0 22 0"
            fill="none"
            stroke={c("right")}
            strokeWidth="2"
          />
          <ellipse cx="20" cy="11" rx="11" ry="4" fill={c("top")} />
        </>
      ) : topic === "software-design" ? (
        <>
          <rect x="8" y="7" width="24" height="27" rx="3" fill={c("left")} />
          <rect x="8" y="7" width="24" height="9" rx="3" fill={c("top")} />
          <path
            d="M13 22h14M13 28h9"
            stroke={c("right")}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </>
      ) : topic === "distributed-systems" ? (
        <>
          <path
            d="M11 12h18M11 12l9 17M29 12l-9 17"
            fill="none"
            stroke={c("right")}
            strokeWidth="3"
          />
          <circle cx="11" cy="12" r="6" fill={c("top")} />
          <circle cx="29" cy="12" r="6" fill={c("left")} />
          <circle cx="20" cy="29" r="6" fill={c("left")} />
        </>
      ) : (
        <>
          <path
            d="M15 10 6 20l9 10"
            fill="none"
            stroke={c("left")}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M25 10l9 10-9 10"
            fill="none"
            stroke={c("left")}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M22.5 8 17.5 32"
            stroke={c("top")}
            strokeWidth="4"
            strokeLinecap="round"
          />
        </>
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
      className="hidden size-[56px] lg:block"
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
  short,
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
  // The name in onboarding's tray, when the title is too long for it.
  short?: string;
}) {
  // The pick's colours, solid (owner, 2026-12-04: no gradients): its topic family's, or
  // distributed systems' blues for a level. The edge and tick take the line tone (3:1 on the page,
  // WCAG 1.4.11); the picked card fills with the tint and stands on its darker face.
  const family = topic ?? "distributed-systems";
  return (
    // Wide screens, the centred stage (owner, 2026-12-04): every choice is a tall card in
    // a row, lifting onto a solid shadow in its colours when picked.
    <label
      style={
        {
          "--tone": `var(--${family}-line)`,
          "--fill": `var(--${family}-tint)`,
          "--depth": `var(--${family}-left)`,
        } as CSSProperties
      }
      className="group relative flex cursor-pointer overflow-hidden items-center gap-3 rounded-2xl border-2 border-hairline bg-card p-4 has-checked:border-(--tone) has-checked:bg-(--fill) has-focus-visible:ring-2 has-focus-visible:ring-select has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-page has-disabled:cursor-not-allowed has-disabled:opacity-50 motion-safe:transition-[translate,box-shadow,background-color,border-color] motion-safe:duration-200 lg:min-h-[230px] lg:flex-col lg:items-center lg:justify-center lg:gap-4 lg:rounded-[28px] lg:p-6 lg:text-center lg:hover:border-hairline-strong lg:hover:shadow-[0_6px_0_var(--hairline-strong),0_18px_36px_-14px_var(--depth)] lg:has-checked:shadow-[0_8px_0_var(--depth),0_24px_56px_-12px_var(--depth)] motion-safe:lg:hover:-translate-y-1.5 motion-safe:lg:has-checked:-translate-y-2"
    >
      <input
        {...input}
        data-label={title}
        data-short={short}
        data-tone={topic}
        className="sr-only"
      />
      {/* The pick's glow, from the corner in its colour, and its burst; decorative. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_0%,color-mix(in_oklab,var(--depth)_30%,transparent),transparent_65%)] opacity-0 group-has-checked:opacity-100 motion-safe:transition-opacity motion-safe:duration-500"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 hidden size-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-(--depth) opacity-0 motion-safe:group-has-checked:block motion-safe:group-has-checked:animate-pick-burst"
      />
      {topic === undefined ? null : (
        <span
          className="relative flex size-12 shrink-0 items-center justify-center rounded-xl bg-(--art) group-has-checked:bg-card motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-safe:group-hover:-translate-y-1 motion-safe:group-has-checked:-translate-y-1.5 lg:size-[88px] lg:rounded-[26px]"
          style={{ "--art": `var(--${topic}-tint)` } as CSSProperties}
        >
          {/* Box and picture stay straight and only rise, the picture a little more
              (owner, 2026-12-04). */}
          <span className="flex motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-safe:group-hover:-translate-y-0.5 motion-safe:group-has-checked:-translate-y-1">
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
        </span>
      )}
      {rank === undefined ? null : (
        <span
          aria-hidden="true"
          // A level's bars sit in a tinted box like a topic's picture.
          className="relative flex size-12 shrink-0 items-end justify-center gap-[3px] rounded-xl bg-(--fill) pb-3 group-has-checked:bg-card motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-translate-y-1 motion-safe:group-has-checked:-translate-y-1.5 lg:size-[88px] lg:gap-1.5 lg:rounded-[26px] lg:pb-4"
        >
          {[1, 2, 3].map((bar) => (
            <span
              key={bar}
              className={`w-1.5 rounded-full lg:w-3.5 ${["h-2 lg:h-5", "h-3.5 lg:h-8", "h-5 lg:h-11"][bar - 1] ?? ""} ${bar <= rank ? "bg-(--depth) group-has-checked:bg-(--tone)" : "bg-hairline-strong group-has-checked:bg-card"}`}
            />
          ))}
        </span>
      )}
      <span className="relative min-w-0 flex-1 lg:flex-none">
        <span className="block font-semibold lg:text-[19px] lg:leading-tight lg:font-bold lg:tracking-[-0.015em]">
          {title}
        </span>
        {detail === undefined ? null : (
          <span className="block text-ink-muted lg:mt-1.5 lg:text-sm lg:text-ink-soft">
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
        className="relative hidden size-6 shrink-0 items-center justify-center rounded-full bg-(--tone) text-page group-has-checked:flex motion-safe:group-has-checked:animate-play-pop lg:absolute lg:top-4 lg:right-4 lg:size-7"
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

// The centred stage (owner, 2026-12-04): wide screens set the choices in one row.
// The goals as onboarding's tray names them, so four fit on one line (owner, 2026-12-04).
const GOAL_SHORT: Record<Goal, string> = {
  "system-design-interviews": "Interviews",
  "stack-i-use": "My stack",
  "finish-that-book": "That book",
  "stay-sharp": "Stay sharp",
};

const OPTIONS = "flex flex-col gap-3 lg:grid lg:grid-cols-3 lg:gap-5";
const TILES =
  "flex flex-col gap-3 lg:grid lg:auto-cols-fr lg:grid-flow-col lg:gap-5";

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
            short={GOAL_SHORT[goal]}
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
