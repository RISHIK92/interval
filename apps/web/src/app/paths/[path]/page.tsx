import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { paths, preferences, sessionReader } from "../../../server/container";
import { BIGINT_ID, type PathAlternative } from "../../../server/ports";
import { parseReading } from "../../../server/reading";
import { ReturnPrompt } from "../../ReturnPrompt";
import { ReadingLink } from "../ReadingLink";
import { SkipSection } from "../SkipSection";
import { TabBar } from "../../TabBar";
import { Card } from "../../ui/Card";
import { startCheckpointAction } from "../../quiz/actions";
import { editPathAction, startPathAction } from "../actions";

export const dynamic = "force-dynamic";

// §5F, wireframe 05, Q-P2-27 (P2-W10-S03): a path's timeline. Sections in order, each
// with its readings (finished ones ticked) and a checkpoint after it; locked sections
// say what unlocks them. A section's checkpoint opens once its readings are finished
// (P2-W10-S04). A reading opens in the reader (or the browser) as a path
// open, which comes back here and asks "Finished?". Edit (P2-W10-S05, C-25, Q-P2-23)
// changes the user's own copy: pause, move, skip or unskip, swap a reading.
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
  return (
    <main className="mx-auto max-w-xl px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:max-w-none lg:pt-10 lg:pr-8 lg:pl-58">
      <TabBar current="paths" firstName={chosen.firstName} />
      {/* Centred in the space beside the sidebar (owner, 2026-11-29). */}
      <div className="flex flex-col gap-6 lg:mx-auto lg:max-w-[36rem]">
        <header className="flex flex-col gap-2">
          <h1 className="text-display">{path.name}</h1>
          <p className="text-ink-muted">{path.why}</p>
          {path.retired ? (
            <p role="status" className="rounded-2xl bg-well px-4 py-3">
              This path was retired. Your progress stays, but it gets no
              updates.
            </p>
          ) : null}
          {path.mine !== "active" && !path.retired ? (
            <form action={startPathAction}>
              <input type="hidden" name="pathId" value={path.pathId} />
              <button
                type="submit"
                className="cursor-pointer rounded-full bg-ink px-5 py-2.5 font-semibold text-page"
              >
                {path.mine === "paused"
                  ? "Resume this path"
                  : "Start this path"}
              </button>
            </form>
          ) : null}
          {editable ? (
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={editing ? here : `${here}?edit=1`}
                className="text-sm font-semibold text-select"
              >
                {editing ? "Done editing" : "Edit path"}
              </a>
              {editing && path.mine === "active" ? (
                <form action={editPathAction}>
                  <input type="hidden" name="edit" value="pause" />
                  <input type="hidden" name="pathId" value={path.pathId} />
                  <button type="submit" className={SECONDARY}>
                    Pause this path
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}
          {next === undefined ? null : (
            <p className="font-semibold">
              Next: <ReadingLink reading={next} pathId={path.pathId} />
            </p>
          )}
        </header>
        <ol className="flex flex-col gap-4">
          {path.sections.map((section, i) => {
            const after = path.sections[i + 1];
            const blocker = path.sections
              .slice(0, i)
              .findLast((s) => s.holdsBack);
            return (
              <li key={section.sectionId} className="flex flex-col gap-3">
                <Card className="flex flex-col gap-3 p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-title">
                      {section.concepts.join(", ")}
                    </h2>
                    {section.open ? null : (
                      <span className="text-sm text-ink-muted">
                        Locked · unlocks after the{" "}
                        {blocker?.concepts.join(", ")} checkpoint
                      </span>
                    )}
                  </div>
                  {section.warning === null ? null : (
                    <p className="text-sm text-ink-muted">
                      Moved ahead of {section.warning.join(", ")}, which this
                      path teaches first.
                    </p>
                  )}
                  {/* Q-P2-30: a direct prerequisite outside the path, never explored;
                  gone once it's explored. */}
                  {section.foundations.length === 0 ? null : (
                    <ul className="flex flex-col gap-1 text-sm">
                      {section.foundations.map((f) => (
                        <li key={f.conceptId}>
                          <span className="text-ink-muted">
                            Builds on {f.name}, which you haven&apos;t read yet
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
                      <p
                        id={`known-${section.sectionId}`}
                        className="text-sm font-semibold"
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
                  <ul className="flex flex-col gap-2">
                    {section.readings.map((r) => (
                      <li key={r.ordinal} className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0">
                            {section.open ? (
                              <ReadingLink reading={r} pathId={path.pathId} />
                            ) : (
                              <span className="font-semibold">
                                {r.articleTitle}
                              </span>
                            )}{" "}
                            <span className="text-sm text-ink-muted">
                              · {r.sourceName}
                              {r.minutes === null
                                ? ""
                                : ` · ${String(r.minutes)} min`}
                            </span>
                          </span>
                          {r.finished ? (
                            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">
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
                                <path d="M5 12l5 5 9-10" />
                              </svg>
                              {/* ADR-0058: an article's state is Completed. */}
                              Completed
                            </span>
                          ) : editing ? (
                            <a
                              href={`${here}?edit=1&swap=${section.sectionId}.${String(r.ordinal)}`}
                              aria-label={`Swap ${r.articleTitle}`}
                              className={SECONDARY}
                            >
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
                </Card>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2">
                  <p className="flex items-center gap-2 text-sm text-ink-muted">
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
                      <path d="M5 21V4h11l-2 4 2 4H5" />
                    </svg>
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
                  {section.checkpoint === "ready" && path.mine === "active" ? (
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
                      <button
                        type="submit"
                        className="cursor-pointer rounded-full bg-ink px-4 py-2 text-sm font-semibold text-page"
                      >
                        Take the checkpoint
                      </button>
                    </form>
                  ) : section.checkpoint === "no_questions" ? (
                    <span className="text-sm text-ink-muted">
                      Checkpoint not ready yet
                    </span>
                  ) : null}
                </div>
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

const SECONDARY =
  "cursor-pointer rounded-full border border-hairline px-3 py-1.5 text-sm font-semibold";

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
    <div className="flex flex-wrap gap-2">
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
      <p className="text-sm text-ink-muted">
        No other reading on these concepts to swap in yet.
      </p>
    );
  return (
    <ul
      className="flex flex-col gap-2 rounded-2xl bg-well p-3"
      aria-label={`Swap ${props.title} for`}
    >
      {props.options.map((o) => (
        <li key={o.itemId} className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm">
            <span className="font-semibold">{o.articleTitle}</span>{" "}
            <span className="text-ink-muted">
              · {o.sourceName}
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
