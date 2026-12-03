import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { paths, preferences, sessionReader } from "../../../server/container";
import {
  BIGINT_ID,
  type PathAlternative,
  type PathReading,
  type PathStep,
} from "../../../server/ports";
import { parseReading } from "../../../server/reading";
import { ReturnPrompt } from "../../ReturnPrompt";
import { Glyph } from "../BookDetail";
import { ReadingLink } from "../ReadingLink";
import { SkipSection } from "../SkipSection";
import { TabBar } from "../../TabBar";
import { buttonClass } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { startCheckpointAction } from "../../quiz/actions";
import { editPathAction, startPathAction } from "../actions";
import { PathArt, type Station } from "./PathArt";

export const dynamic = "force-dynamic";

// §5F, wireframe 05, Q-P2-27 (P2-W10-S03): a path's timeline. Sections in order, each
// with its readings (finished ones ticked) and a checkpoint after it; locked sections
// say what unlocks them. A section's checkpoint opens once its readings are finished
// (P2-W10-S04). A reading opens in the reader (or the browser) as a path
// open, which comes back here and asks "Finished?". Edit (P2-W10-S05, C-25, Q-P2-23)
// changes the user's own copy: pause, move, skip or unskip, swap a reading.
// Redesign (owner, 2026-12-03): a hero with the route and the progress, the next
// reading as its own card, and the sections on a rail where each checkpoint is its
// own step (wireframe 05).
export default async function PathPage(props: {
  params: Promise<{ path: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  const { path: pathId } = await props.params;
  if (!BIGINT_ID.test(pathId)) redirect("/paths");
  const chosen = await preferences().get(actor.userId);
  if (chosen === null) redirect("/onboarding");
  const path = await paths().path(actor.userId, pathId);
  if (path === null) notFound();
  const params = await props.searchParams;
  const asked = parseReading(
    typeof params["ask"] === "string" ? params["ask"] : undefined,
  );
  const ask = asked === null ? null : { itemId: asked };
  // Edits are for a follower of a live path; ?swap=<section>.<ordinal> lists one
  // reading's alternatives.
  const editable = path.mine !== null && !path.retired;
  const editing = editable && params["edit"] === "1";
  const swap =
    editing && typeof params["swap"] === "string"
      ? /^(\d{1,18})\.(\d{1,4})$/.exec(params["swap"])
      : null;
  // An ordinal is a smallint: anything larger names no session.
  const swapping =
    swap?.[1] === undefined || swap[2] === undefined || Number(swap[2]) > 32767
      ? null
      : {
          sectionId: swap[1],
          ordinal: Number(swap[2]),
          options: await paths().alternatives(
            actor.userId,
            swap[1],
            Number(swap[2]),
          ),
        };
  const here = `/paths/${path.pathId}`;
  const next = path.sections
    .filter((s) => s.open && !s.skipped)
    .flatMap((s) => s.readings)
    .find((r) => !r.finished && !r.linkBroken);
  const nextSection =
    next === undefined
      ? undefined
      : path.sections.find((s) => s.readings.includes(next));
  // The section the user is on: the next reading's, else one whose checkpoint waits.
  const nowId = (
    nextSection ?? path.sections.find((s) => s.checkpoint === "ready")
  )?.sectionId;
  const stage = (s: PathStep): Stage =>
    s.checkpoint === "passed" || s.skipped
      ? "done"
      : !s.open
        ? "locked"
        : s.sectionId === nowId
          ? "now"
          : "open";
  // Progress counts what's still in the user's copy: a skipped section is set aside.
  const counted = path.sections.filter((s) => !s.skipped);
  const readings = counted.flatMap((s) => s.readings);
  const completed = readings.filter((r) => r.finished).length;
  const passed = counted.filter((s) => s.checkpoint === "passed").length;
  const share =
    readings.length === 0 ? 0 : Math.round((completed / readings.length) * 100);
  return (
    <main className="mx-auto max-w-xl px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:max-w-none lg:pt-10 lg:pr-8 lg:pl-58">
      <TabBar current="paths" firstName={chosen.firstName} />
      {/* Centred in the space beside the sidebar (owner, 2026-11-29). */}
      <div className="flex flex-col gap-6 lg:mx-auto lg:max-w-[42rem]">
        <header>
          <Card className="overflow-hidden">
            <PathArt
              stations={path.sections.map((s): Station => {
                const at = stage(s);
                return at === "done" || at === "now" ? at : "ahead";
              })}
            />
            <div className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-col gap-1.5">
                {path.retired ? null : path.mine === "active" ? (
                  <p className={`${CHIP} bg-go-soft text-go-text`}>Your path</p>
                ) : path.mine === "paused" ? (
                  <p className={`${CHIP} bg-well text-ink-muted`}>Paused</p>
                ) : null}
                <h1 className="text-display">{path.name}</h1>
                <p className="text-ink-muted">{path.why}</p>
              </div>
              <div className="flex flex-col gap-2">
                <div
                  aria-hidden="true"
                  className="h-2 overflow-hidden rounded-full bg-track"
                >
                  <div
                    className="h-full rounded-full bg-go motion-safe:transition-[width] motion-safe:duration-500"
                    style={{ width: `${String(share)}%` }}
                  />
                </div>
                <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-ink-muted">
                  <span>
                    <span className="font-semibold text-ink tabular-nums">
                      {completed} of {readings.length}
                    </span>{" "}
                    {readings.length === 1 ? "reading" : "readings"} completed
                  </span>
                  <span>
                    <span className="font-semibold text-ink tabular-nums">
                      {passed} of {counted.length}
                    </span>{" "}
                    {counted.length === 1 ? "checkpoint" : "checkpoints"} passed
                  </span>
                </p>
              </div>
              {path.retired ? (
                <p
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl bg-well px-4 py-3 text-sm"
                >
                  <Glyph d={INFO} className="mt-px size-4 text-ink-muted" />
                  <span>
                    This path was retired. Your progress stays, but it gets no
                    updates.
                  </span>
                </p>
              ) : null}
              {/* Wireframe 05: Edit (pause, reorder, skip) sits in the header. */}
              {path.mine !== "active" && !path.retired ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <form action={startPathAction}>
                    <input type="hidden" name="pathId" value={path.pathId} />
                    <button
                      type="submit"
                      className={`${buttonClass()} h-11 cursor-pointer gap-2`}
                    >
                      <Glyph d={PLAY} className="size-4" />
                      {path.mine === "paused"
                        ? "Resume this path"
                        : "Start this path"}
                    </button>
                  </form>
                  {editable ? <EditLink here={here} editing={editing} /> : null}
                </div>
              ) : editable ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <EditLink here={here} editing={editing} />
                  {editing && path.mine === "active" ? (
                    <form action={editPathAction}>
                      <input type="hidden" name="edit" value="pause" />
                      <input type="hidden" name="pathId" value={path.pathId} />
                      <button
                        type="submit"
                        className={`${buttonClass("secondary")} h-11 cursor-pointer gap-2 hover:bg-well`}
                      >
                        <Glyph d={PAUSE} className="size-4" />
                        Pause this path
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Card>
        </header>
        {next === undefined || nextSection === undefined ? null : (
          <section aria-label="Up next">
            <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
              <span
                aria-hidden="true"
                className="hidden size-12 shrink-0 items-center justify-center rounded-2xl bg-(--distributed-systems-tint) text-(--distributed-systems-line) sm:flex"
              >
                <Glyph d={BOOK} className="size-6" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-sm font-semibold text-ink-muted">
                  Next:{" "}
                  <ReadingLink
                    reading={next}
                    pathId={path.pathId}
                    className="mt-0.5 block text-section text-ink underline-offset-4 hover:underline"
                  />
                </p>
                <p className="text-sm text-ink-muted">
                  {nextSection.concepts.join(", ")} · {next.sourceName}
                  {next.minutes === null
                    ? ""
                    : ` · ${String(next.minutes)} min`}
                </p>
                <p className="text-sm text-ink-muted">
                  {thenCheckpoint(nextSection, next)}
                </p>
              </div>
              <ReadingLink
                reading={next}
                pathId={path.pathId}
                label="Start reading"
                className={`${buttonClass()} h-11 shrink-0 gap-2 transition-transform motion-safe:active:scale-[0.98]`}
              />
            </Card>
          </section>
        )}
        <ol aria-label="Sections and checkpoints" className="flex flex-col">
          {path.sections.map((section, i) => {
            const after = path.sections[i + 1];
            const blocker = path.sections
              .slice(0, i)
              .findLast((s) => s.holdsBack);
            const at = stage(section);
            const lit = at === "done";
            const open = section.open;
            const minutes = section.readings.reduce(
              (sum, r) => sum + (r.minutes ?? 0),
              0,
            );
            const ready =
              section.checkpoint === "ready" && path.mine === "active";
            return (
              <li key={section.sectionId} className="flex flex-col">
                <Step
                  marker={
                    <SectionMarker
                      stage={at}
                      skipped={section.skipped}
                      n={i + 1}
                    />
                  }
                  above={i > 0}
                  below
                  lit={lit}
                  offset="h-5"
                >
                  <div
                    className={`flex flex-col gap-4 p-4 sm:p-5 ${
                      at === "locked"
                        ? "rounded-3xl border border-hairline bg-well"
                        : `rounded-3xl border border-hairline bg-card shadow-card ${
                            at === "now" ? "ring-2 ring-select" : ""
                          }`
                    }`}
                  >
                    <div className="flex flex-col gap-1">
                      <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                        Section {i + 1} ·{" "}
                        {section.readings.length === 1
                          ? "1 reading"
                          : `${String(section.readings.length)} readings`}
                        {minutes === 0 ? "" : ` · about ${String(minutes)} min`}
                      </p>
                      <h2
                        className={`text-title ${at === "locked" ? "text-ink-muted" : ""}`}
                      >
                        {section.concepts.join(", ")}
                      </h2>
                      {section.open ? null : (
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-muted">
                          <Glyph d={LOCK} className="size-4" />
                          <span>
                            Locked · unlocks after the{" "}
                            {blocker?.concepts.join(", ")} checkpoint
                          </span>
                        </p>
                      )}
                    </div>
                    {section.warning === null ? null : (
                      <p className="flex items-start gap-2.5 rounded-2xl bg-well px-4 py-3 text-sm text-ink-muted">
                        <Glyph d={INFO} className="mt-px size-4" />
                        <span>
                          Moved ahead of {section.warning.join(", ")}, which
                          this path teaches first.
                        </span>
                      </p>
                    )}
                    {/* Q-P2-30: a direct prerequisite outside the path, never explored;
                    gone once it's explored. */}
                    {section.foundations.length === 0 ? null : (
                      <ul className="flex flex-col gap-1.5 rounded-2xl bg-well px-4 py-3 text-sm">
                        {section.foundations.map((f) => (
                          <li key={f.conceptId}>
                            <span className="text-ink-muted">
                              Builds on {f.name}, which you haven&apos;t read
                              yet
                              {f.reading === null ? "." : ": "}
                            </span>
                            {f.reading === null ? null : (
                              <ReadingLink
                                reading={f.reading}
                                pathId={path.pathId}
                              />
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {/* Q-P2-29: a section the user has mastered suggests skipping it. */}
                    {!editing &&
                    editable &&
                    section.mastered &&
                    section.open &&
                    section.checkpoint !== "passed" &&
                    !section.skipped ? (
                      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-go-soft px-4 py-3">
                        <Glyph d={STAR} className="size-4 text-go-text" />
                        <p
                          id={`known-${section.sectionId}`}
                          className="flex-1 text-sm font-semibold"
                        >
                          You&apos;ve mastered this.
                        </p>
                        <SkipSection
                          describedBy={`known-${section.sectionId}`}
                          sectionId={section.sectionId}
                          name={section.concepts.join(", ")}
                          reason="mastered"
                          back={here}
                        />
                      </div>
                    ) : null}
                    {editing ? (
                      <SectionControls
                        sectionId={section.sectionId}
                        name={section.concepts.join(", ")}
                        first={i === 0}
                        last={after === undefined}
                        skippable={
                          section.checkpoint !== "passed" && !section.skipped
                        }
                        skipped={section.skipped}
                        back={here}
                      />
                    ) : null}
                    <ul className="flex flex-col divide-y divide-hairline">
                      {section.readings.map((r) => (
                        <li
                          key={r.ordinal}
                          className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex items-start gap-3">
                            <ReadingDot
                              reading={r}
                              open={open}
                              next={r === next}
                            />
                            <div className="min-w-0 flex-1">
                              {open ? (
                                <ReadingLink
                                  reading={r}
                                  pathId={path.pathId}
                                  className="leading-snug font-semibold text-ink underline decoration-hairline-strong underline-offset-4 hover:decoration-select"
                                />
                              ) : (
                                <span className="leading-snug font-semibold text-ink-muted">
                                  {r.articleTitle}
                                </span>
                              )}
                              <p className="mt-0.5 text-sm text-ink-muted">
                                {r.sourceName}
                                {r.minutes === null
                                  ? ""
                                  : ` · ${String(r.minutes)} min`}
                              </p>
                            </div>
                            {r.finished ? (
                              <span className="shrink-0 rounded-full bg-go-soft px-2.5 py-1 text-xs font-semibold text-go-text">
                                {/* ADR-0058: an article's state is Completed. */}
                                Completed
                              </span>
                            ) : editing ? (
                              <a
                                href={`${here}?edit=1&swap=${section.sectionId}.${String(r.ordinal)}`}
                                aria-label={`Swap ${r.articleTitle}`}
                                className={SECONDARY}
                              >
                                <Glyph d={SWAP} className="size-3.5" />
                                Swap
                              </a>
                            ) : null}
                          </div>
                          {swapping?.sectionId === section.sectionId &&
                          swapping.ordinal === r.ordinal ? (
                            <SwapList
                              sectionId={section.sectionId}
                              ordinal={r.ordinal}
                              title={r.articleTitle}
                              options={swapping.options}
                            />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                </Step>
                {/* Wireframe 05: the checkpoint is its own step, with the pass mark
                and what it unlocks. */}
                <Step
                  marker={
                    <CheckpointMarker
                      checkpoint={section.checkpoint}
                      ready={ready}
                    />
                  }
                  above
                  below={after !== undefined}
                  lit={lit}
                  offset="h-3"
                >
                  <div
                    className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3 ${
                      section.checkpoint === "passed"
                        ? "bg-go-soft"
                        : ready
                          ? "bg-live/10"
                          : "border border-dashed border-hairline-strong"
                    }`}
                  >
                    <p
                      className={`min-w-0 flex-1 text-sm ${
                        section.checkpoint === "passed"
                          ? "font-semibold text-go-text"
                          : ready
                            ? "font-semibold"
                            : "text-ink-muted"
                      }`}
                    >
                      {section.checkpoint === "passed"
                        ? "Checkpoint passed"
                        : section.checkpoint === "skipped"
                          ? "Skipped · no checkpoint"
                          : section.size === 0
                            ? "Checkpoint"
                            : `Checkpoint · Pass ${String(section.passMark)} of ${String(section.size)} ${
                                after === undefined
                                  ? "to finish the path"
                                  : `to unlock ${after.concepts.join(", ")}`
                              }`}
                    </p>
                    {ready ? (
                      <form action={startCheckpointAction}>
                        <input
                          type="hidden"
                          name="sectionId"
                          value={section.sectionId}
                        />
                        <input
                          type="hidden"
                          name="back"
                          value={`/paths/${path.pathId}`}
                        />
                        <button type="submit" className={CHECKPOINT_BUTTON}>
                          <Glyph d={BOLT} className="size-4" />
                          Take the checkpoint
                        </button>
                      </form>
                    ) : section.checkpoint === "no_questions" ? (
                      <span className="text-sm text-ink-muted">
                        Checkpoint not ready yet
                      </span>
                    ) : null}
                  </div>
                </Step>
              </li>
            );
          })}
        </ol>
        <ReturnPrompt initialAsk={ask} back={`/paths/${path.pathId}`}>
          {null}
        </ReturnPrompt>
      </div>
    </main>
  );
}

type Stage = "done" | "now" | "open" | "locked";

const CHIP =
  "self-start rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide uppercase";
const SECONDARY =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-card px-3 py-1.5 text-sm font-semibold hover:bg-well focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select";
const CHECKPOINT_BUTTON =
  "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-page transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select motion-safe:active:scale-[0.98]";
const MARKER =
  "flex shrink-0 items-center justify-center rounded-full text-[0.8125rem] font-bold tabular-nums";

// The design's line icons (24-unit grid).
const CHECK = "m5 12.5 4.5 4.5L19 7.5";
const FLAG = "M5 21V4h11l-2 4 2 4H5";
const BOLT = "M13 2 4 14h7l-1 8 9-12h-7z";
const LOCK = "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z";
const DASH = "M6 12h12";
const INFO = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01";
const PLAY = "M7 4.5v15l12-7.5z";
const PAUSE = "M9 5v14M15 5v14";
const PENCIL = "M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4";
const SWAP = "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7";
const BOOK = "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7";
const STAR =
  "m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z";

function EditLink({ here, editing }: { here: string; editing: boolean }) {
  return (
    <a
      href={editing ? here : `${here}?edit=1`}
      className={`${buttonClass(editing ? "act" : "secondary")} h-11 gap-2 ${editing ? "" : "hover:bg-well"}`}
    >
      <Glyph d={editing ? CHECK : PENCIL} className="size-4" />
      {editing ? "Done editing" : "Edit path"}
    </a>
  );
}

// "And then": what stands between the next reading and its section's checkpoint.
function thenCheckpoint(section: PathStep, next: PathReading): string {
  const more = section.readings.filter(
    (r) => r !== next && !r.finished && !r.linkBroken,
  ).length;
  const name = section.concepts.join(", ");
  return more === 0
    ? `Then the ${name} checkpoint`
    : `${String(more)} more ${more === 1 ? "reading" : "readings"}, then the ${name} checkpoint`;
}

// One step on the timeline's rail: its marker, and the line above and below it, lit
// once the section is done. `offset` lines the marker up with the step's first line.
function Step(props: {
  marker: ReactNode;
  above: boolean;
  below: boolean;
  lit: boolean;
  offset: string;
  children: ReactNode;
}) {
  const line = (on: boolean) =>
    on ? (props.lit ? "bg-go" : "bg-hairline-strong") : "bg-transparent";
  return (
    <div className="flex gap-3 sm:gap-4">
      <div
        aria-hidden="true"
        className="flex w-8 shrink-0 flex-col items-center"
      >
        <span
          className={`w-0.5 shrink-0 ${props.offset} ${line(props.above)}`}
        />
        {props.marker}
        <span className={`w-0.5 flex-1 ${line(props.below)}`} />
      </div>
      <div className="min-w-0 flex-1 pb-4">{props.children}</div>
    </div>
  );
}

function SectionMarker({
  stage,
  skipped,
  n,
}: {
  stage: Stage;
  skipped: boolean;
  n: number;
}) {
  if (skipped)
    return (
      <span
        className={`${MARKER} size-8 border border-hairline bg-well text-ink-muted`}
      >
        <Glyph d={DASH} className="size-4" />
      </span>
    );
  switch (stage) {
    case "done":
      return (
        <span className={`${MARKER} size-8 bg-go text-page`}>
          <Glyph d={CHECK} className="size-4" />
        </span>
      );
    case "now":
      return (
        <span
          className={`${MARKER} size-8 border-2 border-select bg-(--distributed-systems-tint)`}
        >
          {n}
        </span>
      );
    case "open":
      return (
        <span
          className={`${MARKER} size-8 border-[1.5px] border-hairline-strong bg-card text-ink-muted`}
        >
          {n}
        </span>
      );
    case "locked":
      return (
        <span
          className={`${MARKER} size-8 border border-hairline bg-well text-ink-muted`}
        >
          <Glyph d={LOCK} className="size-3.5" />
        </span>
      );
  }
}

function CheckpointMarker({
  checkpoint,
  ready,
}: {
  checkpoint: PathStep["checkpoint"];
  ready: boolean;
}) {
  return checkpoint === "passed" ? (
    <span className={`${MARKER} size-7 bg-go text-page`}>
      <Glyph d={FLAG} className="size-3.5" />
    </span>
  ) : ready ? (
    <span className={`${MARKER} size-7 bg-live/15 text-wrong`}>
      <Glyph d={BOLT} className="size-3.5" />
    </span>
  ) : (
    <span
      className={`${MARKER} size-7 border border-hairline bg-card text-ink-muted`}
    >
      <Glyph d={FLAG} className="size-3.5" />
    </span>
  );
}

// A reading's state at a glance; the words (Completed, the link) say the same.
function ReadingDot({
  reading,
  open,
  next,
}: {
  reading: PathReading;
  open: boolean;
  next: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${
        reading.finished
          ? "bg-go text-page"
          : next
            ? "border-2 border-select bg-(--distributed-systems-tint)"
            : open
              ? "border-2 border-track"
              : "border-2 border-dashed border-hairline-strong"
      }`}
    >
      {reading.finished ? <Glyph d={CHECK} className="size-3" /> : null}
    </span>
  );
}

function SectionControls(props: {
  sectionId: string;
  name: string;
  first: boolean;
  last: boolean;
  skippable: boolean;
  skipped: boolean;
  back: string;
}) {
  return (
    <div className="flex flex-wrap gap-2 rounded-2xl bg-well p-2">
      {props.first ? null : (
        <Edit
          sectionId={props.sectionId}
          edit="up"
          name={`Move ${props.name} up`}
        >
          ↑ Up
        </Edit>
      )}
      {props.last ? null : (
        <Edit
          sectionId={props.sectionId}
          edit="down"
          name={`Move ${props.name} down`}
        >
          ↓ Down
        </Edit>
      )}
      {props.skipped ? (
        <Edit
          sectionId={props.sectionId}
          edit="unskip"
          name={`Unskip ${props.name}`}
        >
          Unskip
        </Edit>
      ) : props.skippable ? (
        <SkipSection
          sectionId={props.sectionId}
          name={props.name}
          reason="user"
          back={`${props.back}?edit=1`}
        />
      ) : null}
    </div>
  );
}

function Edit(props: {
  sectionId: string;
  edit: "up" | "down" | "unskip";
  name: string;
  children: string;
}) {
  return (
    <form action={editPathAction}>
      <input type="hidden" name="sectionId" value={props.sectionId} />
      <button
        type="submit"
        name="edit"
        value={props.edit}
        aria-label={props.name}
        className={SECONDARY}
      >
        {props.children}
      </button>
    </form>
  );
}

function SwapList(props: {
  sectionId: string;
  ordinal: number;
  title: string;
  options: PathAlternative[];
}) {
  if (props.options.length === 0)
    return (
      <p className="ml-8 rounded-2xl bg-well px-4 py-3 text-sm text-ink-muted">
        No other reading on these concepts to swap in yet.
      </p>
    );
  return (
    <ul
      className="ml-8 flex flex-col divide-y divide-hairline rounded-2xl bg-well px-4 py-1"
      aria-label={`Swap ${props.title} for`}
    >
      {props.options.map((o) => (
        <li
          key={o.itemId}
          className="flex items-center justify-between gap-3 py-2.5"
        >
          <span className="min-w-0 text-sm">
            <span className="block leading-snug font-semibold">
              {o.articleTitle}
            </span>
            <span className="block text-ink-muted">
              {o.sourceName}
              {o.minutes === null ? "" : ` · ${String(o.minutes)} min`}
            </span>
          </span>
          <form action={editPathAction}>
            <input type="hidden" name="edit" value="swap" />
            <input type="hidden" name="sectionId" value={props.sectionId} />
            <input type="hidden" name="ordinal" value={props.ordinal} />
            <input type="hidden" name="itemId" value={o.itemId} />
            <button
              type="submit"
              aria-label={`Use this: ${o.articleTitle}`}
              className={SECONDARY}
            >
              Use this
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}
