import type { ReactNode } from "react";
import { LEVELS } from "../../../server/ports";
import { LEVEL_NAMES } from "../../../server/choice-names";
import { Button } from "../../ui/Button";
import { profileAccount } from "../account";
import {
  resetInferredAction,
  unhideSourceAction,
  updatePreferencesAction,
} from "../actions";
import { preferencesView } from "../../../server/profile-choices";
import { Cube, ProfileFrame, topicVar } from "../ProfileFrame";

export const dynamic = "force-dynamic";

// Fixed text per key: the query string picks which, never what it says.
const MISSING: Record<string, string> = {
  goal: "Pick at least one goal.",
  topic: "Pick at least one topic.",
  level: "Pick a level.",
  // ADR-0049: a topic that isn't offered, from a stale or forged form.
  "topic-unavailable": "That topic isn't available yet.",
};

const CARD = "rounded-3xl border border-hairline bg-card";
const TICK = (
  <path
    d="m5 12.5 4.5 4.5L19 7.5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

// Profile's Preferences tab (owner, 2026-12-03): what shapes the feed (§5A, "view, edit,
// or reset anything inferred"; PER-1, Q-P1-36, P1-W4-S08). The choices are a plain form,
// so they save without JavaScript; the app reads and saves the same through
// /api/preferences (choices.ts).
export default async function PreferencesPage(props: {
  searchParams: Promise<{ saved?: string; missing?: string }>;
}) {
  const { actor, chosen, me } = await profileAccount("/profile/preferences");
  const { saved, missing } = await props.searchParams;
  const view = await preferencesView(actor.userId, chosen);
  // The wireframe's "Inferred interests show a count to review".
  const toReview =
    view.inferred.more.length +
    view.inferred.less.length +
    view.inferred.avoided.length;
  return (
    <ProfileFrame
      current="preferences"
      firstName={chosen.firstName}
      username={me.username}
      chosen={chosen}
    >
      <form
        id="choices"
        action={updatePreferencesAction}
        className={`${CARD} flex scroll-mt-6 flex-col gap-7 p-5 shadow-card lg:p-7`}
      >
        <fieldset
          aria-labelledby="goals-title"
          className="flex flex-col gap-3.5"
        >
          <div>
            <h2
              id="goals-title"
              className="text-[22px] font-bold tracking-[-0.015em]"
            >
              What should your breaks add up to?
            </h2>
            <p className="mt-1 text-[15px] text-ink-muted">
              Pick one or more. Your feed mixes them.
            </p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-3">
            {view.goalOptions.map((goal) => (
              <label
                key={goal.id}
                className={`${PICKED} relative flex min-h-[150px] flex-col gap-3 rounded-[18px] p-[18px]`}
              >
                <input
                  type="checkbox"
                  name="goal"
                  value={goal.id}
                  defaultChecked={view.goals.some((g) => g === goal.id)}
                  className="sr-only"
                />
                <span
                  className="flex size-12 items-center justify-center rounded-[14px]"
                  style={{ background: topicVar(goal.topic, "tint") }}
                >
                  <Cube family={goal.topic} className="size-8" />
                </span>
                <span className="text-[17px] leading-tight font-semibold">
                  {goal.title}
                </span>
                <span className="-mt-1.5 text-sm text-ink-muted">
                  {goal.detail}
                </span>
                <span
                  aria-hidden="true"
                  className="absolute top-3.5 right-3.5 hidden size-[26px] items-center justify-center rounded-full bg-select text-page group-has-checked:flex"
                >
                  <svg viewBox="0 0 24 24" className="size-4">
                    {TICK}
                  </svg>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset
          aria-labelledby="topics-title"
          className="flex flex-col gap-3.5 border-t border-hairline pt-6"
        >
          <div>
            <h2 id="topics-title" className="text-[19px] font-bold">
              Topics
            </h2>
            <p className="mt-1 text-[15px] text-ink-muted">
              What your concepts and challenges come from.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {view.topicOptions.map((topic) => (
              <label
                key={topic.id}
                className={`${PICKED} flex h-[52px] items-center gap-2.5 rounded-full pr-[18px] pl-2 text-base font-semibold`}
              >
                <input
                  type="checkbox"
                  name="topic"
                  value={topic.id}
                  defaultChecked={view.topics.includes(topic.id)}
                  className="sr-only"
                />
                <span
                  className="flex size-9 items-center justify-center rounded-full"
                  style={{ background: topicVar(topic.id, "tint") }}
                >
                  <Cube family={topic.id} className="size-6" />
                </span>
                {topic.name}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="hidden size-[18px] text-select group-has-checked:block"
                >
                  {TICK}
                </svg>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset
          aria-labelledby="level-title"
          className="flex flex-col gap-3.5 border-t border-hairline pt-6"
        >
          <div>
            <h2 id="level-title" className="text-[19px] font-bold">
              Your level
            </h2>
            <p className="mt-1 text-[15px] text-ink-muted">
              Sets how deep explanations and questions go.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 self-start rounded-[14px] bg-well p-1">
            {LEVELS.map((level) => (
              <label
                key={level}
                className="flex h-11 cursor-pointer items-center rounded-[10px] px-[22px] text-[15px] font-semibold text-ink-soft has-checked:bg-lift has-checked:text-ink has-checked:shadow-card has-focus-visible:ring-2 has-focus-visible:ring-select"
              >
                <input
                  type="radio"
                  name="level"
                  value={level}
                  required
                  defaultChecked={view.level === level}
                  className="sr-only"
                />
                {LEVEL_NAMES[level]}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3.5 border-t border-hairline pt-6">
          <Button type="submit" className="h-[50px] px-7">
            Save choices
          </Button>
          {saved === "choices" ? (
            <p role="status" className="text-sm text-go-text">
              Your choices are saved. Your feed updates in a moment.
            </p>
          ) : missing !== undefined && Object.hasOwn(MISSING, missing) ? (
            <p role="alert" className="text-sm text-wrong">
              {MISSING[missing]}
            </p>
          ) : (
            <p className="text-sm text-ink-muted">
              Your choices always win over what your feedback suggests.
            </p>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-stretch gap-5">
        <section
          aria-labelledby="inferred-title"
          className={`${CARD} flex flex-[2_1_460px] flex-col gap-4 px-5 py-6 lg:px-7`}
        >
          <div>
            <h2
              id="inferred-title"
              className="flex items-center gap-2 text-[19px] font-bold"
            >
              Inferred from your feedback
              <span className="rounded-full bg-well px-2 py-0.5 text-[13px] font-semibold text-ink-soft tabular-nums">
                {toReview}
                <span className="sr-only"> to review</span>
              </span>
            </h2>
            <p className="mt-1 text-[15px] text-ink-muted">
              These shape your feed alongside your choices. Your choices always
              win.
            </p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
            <Inferred title="More like these" empty="Nothing yet">
              {view.inferred.more.map((item) => (
                <li key={item.itemId}>{item.title}</li>
              ))}
            </Inferred>
            <Inferred title="Less like these" empty="Nothing yet">
              {view.inferred.less.map((item) => (
                <li key={item.itemId}>{item.title}</li>
              ))}
            </Inferred>
            <Inferred title="Not interested" empty="No topics pushed down">
              {view.inferred.avoided.map((concept) => (
                <li key={concept.slug}>{concept.name}</li>
              ))}
            </Inferred>
          </div>
          <form
            action={resetInferredAction}
            className="flex flex-wrap items-center gap-3"
          >
            <button
              type="submit"
              disabled={toReview === 0}
              className="h-11 cursor-pointer rounded-full border-[1.5px] border-hairline-strong px-5 text-[15px] font-semibold disabled:cursor-default disabled:border-hairline disabled:text-ink-muted"
            >
              Reset inferred interests
            </button>
            {saved === "reset" ? (
              <p role="status" className="text-sm text-go-text">
                Inferred interests reset.
              </p>
            ) : null}
          </form>
        </section>

        <section
          aria-labelledby="hidden-title"
          className={`${CARD} flex flex-[1_1_280px] flex-col gap-2 px-5 py-6 lg:px-7`}
        >
          <h2 id="hidden-title" className="text-[19px] font-bold">
            Hidden sources
          </h2>
          {saved === "unhidden" ? (
            <p role="status" className="text-sm text-go-text">
              Source shown again. Your feed updates in a moment.
            </p>
          ) : null}
          {view.hidden.length === 0 ? (
            <p className="text-[15px] text-ink-muted">No hidden sources.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {view.hidden.map((source) => (
                <li key={source.sourceId}>
                  <form
                    action={unhideSourceAction}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="min-w-0 truncate font-semibold">
                      {source.name}
                    </span>
                    <input
                      type="hidden"
                      name="sourceId"
                      value={source.sourceId}
                    />
                    <button
                      type="submit"
                      aria-label={`Show ${source.name} again`}
                      className="h-10 shrink-0 cursor-pointer rounded-full border-[1.5px] border-hairline-strong px-4 text-sm font-semibold"
                    >
                      Show again
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </ProfileFrame>
  );
}

// A goal card or topic chip: the whole thing is the label, its input kept focusable for
// keyboards and screen readers, so the focus ring shows on it.
const PICKED =
  "group cursor-pointer border-[1.5px] border-hairline text-left has-checked:border-2 has-checked:border-select has-checked:bg-select/10 has-focus-visible:ring-2 has-focus-visible:ring-select";

function Inferred({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <div className="rounded-2xl bg-well px-4 py-3.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children.length === 0 ? (
        <p className="mt-1 text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-0.5 text-sm text-ink-soft">
          {children}
        </ul>
      )}
    </div>
  );
}
