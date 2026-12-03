import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { LIBRARY_LIMIT } from "@interval/api-client";
import type { Topic } from "@interval/db";
import { preferences, sessionReader } from "../../server/container";
import {
  type LibraryPlace,
  libraryHref,
  outHref,
  readHref,
} from "../../server/outbound";
import type { HistoryItem, NoteEntry, SavedItem } from "../../server/ports";
import { parseReading } from "../../server/reading";
import { AudioQueue } from "../listen/AudioQueue";
import { stateLabel } from "../articleState";
import { NoteBox } from "../NoteBox";
import { Cube, topicVar } from "../profile/ProfileFrame";
import { ReturnPrompt } from "../ReturnPrompt";
import { TabBar } from "../TabBar";
import { Card } from "../ui/Card";
import { startReviewAction } from "../quiz/actions";
import { libraryUnsaveAction } from "./actions";
import { type LibraryView, libraryView } from "./view";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03: one tab at a time, picked by ?tab= (a link each, so it works
// without script). Each panel keeps the id old links into its section used.
const TABS = [
  { tab: "saved", name: "Saved", href: "/library", id: "saved" },
  { tab: "notes", name: "Notes", href: "/library?tab=notes", id: "notes" },
  {
    tab: "audio",
    name: "Audio",
    href: "/library?tab=audio",
    id: "audio-queue",
  },
  {
    tab: "history",
    name: "History",
    href: "/library?tab=history",
    id: "history",
  },
] as const;
type Tab = (typeof TABS)[number];

// The search box's words: a long paste is cut, never refused.
const QUERY_MAX = 200;

// The Library tab (§4.1, §5I, C-06, Q-P1-19, P1-W5-S05): what you saved and what you
// read. Everything, hidden sources included: it is the reader's own record, not the
// feed.
// The link follows the article's state (ADR-0058): Open article when unread, Continue
// reading when opened, Read again when completed; always the article's own page. In
// Interval's reader when the page can be framed (ADR-0018), marked so Back asks; else
// the browser. Unless the weekly check found the page gone (P1-W6-S03): the item stays
// listed so the reader knows why it left the feed.
function ReadLink(props: {
  item: SavedItem | HistoryItem;
  place: LibraryPlace;
}) {
  const { item } = props;
  const label =
    item.state === "completed"
      ? "Read again"
      : item.state === "continue_reading"
        ? "Continue reading"
        : "Open article";
  return (
    <LibraryLink
      itemId={item.itemId}
      label={label}
      name={`${label}: ${item.articleTitle}`}
      frameable={item.frameable}
      linkBroken={item.linkBroken}
      place={props.place}
    />
  );
}

const PILL =
  "inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold";

// A link out of the Library to the article on the publisher's page: the in-app reader
// when it can frame it, else the browser through /out. The reader comes back to the
// tab and search it was opened from (owner, 2026-12-03).
function LibraryLink(props: {
  itemId: string;
  label: string;
  name: string;
  frameable: boolean;
  linkBroken: boolean;
  place: LibraryPlace;
}) {
  const { itemId, label, name } = props;
  if (props.linkBroken)
    return (
      <p className="rounded-full bg-well px-3 py-1 text-[13px] font-semibold text-ink-muted">
        Link broken
      </p>
    );
  const className = `${PILL} bg-ink text-page hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select`;
  return props.frameable ? (
    <a
      href={readHref({ itemId, from: { library: props.place } })}
      data-read-item={itemId}
      aria-label={name}
      className={className}
    >
      {label}
    </a>
  ) : (
    <a
      href={outHref({ itemId, from: "library", target: "original" })}
      data-item={itemId}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={name}
      className={className}
    >
      {label}
    </a>
  );
}

function Glyph({ path, className }: { path: string; className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

// Each kind of row with its mark, in a topic family's colours (tokens.css).
const MARKS = {
  saved: { family: "databases", path: "M6 3h12v18l-6-4-6 4z" },
  note: {
    family: "system-design",
    path: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h4",
  },
  read: {
    family: "distributed-systems",
    path: "M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z",
  },
} satisfies Record<string, { family: Topic; path: string }>;

function Mark({ kind }: { kind: keyof typeof MARKS }) {
  const { family, path } = MARKS[kind];
  return (
    <span
      aria-hidden="true"
      className="flex size-11 shrink-0 items-center justify-center rounded-[13px]"
      style={{
        background: topicVar(family, "tint"),
        color: topicVar(family, "line"),
      }}
    >
      <Glyph path={path} className="size-5" />
    </span>
  );
}

// A saved or read article: its mark, title and source, then what can be done with it
// (beside it on wide screens).
function Row(props: {
  kind: "saved" | "read";
  title: string;
  meta: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3.5 px-4 py-4 sm:px-5">
      <Mark kind={props.kind} />
      <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
        <div className="min-w-0 flex-1">
          <p className="text-base leading-snug font-semibold">{props.title}</p>
          <p className="mt-0.5 text-[13px] text-ink-muted">{props.meta}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:shrink-0 lg:justify-end">
          {props.children}
        </div>
      </div>
    </li>
  );
}

// ADR-0058: a completed article says so; Continue reading is its link's own words.
function Completed(props: { item: SavedItem | HistoryItem }) {
  return props.item.state === "completed" ? (
    <p className="rounded-full bg-go-soft/40 px-3 py-1 text-[13px] font-semibold text-go-text">
      {stateLabel(props.item.state)}
    </p>
  ) : null;
}

// A note goes back to its article on the publisher's page (§3.2).
function NoteLink(props: { note: NoteEntry; place: LibraryPlace }) {
  const { note } = props;
  return (
    <LibraryLink
      itemId={note.itemId}
      label="Open article"
      name={`Open article: ${note.articleTitle}`}
      frameable={note.frameable}
      linkBroken={note.linkBroken}
      place={props.place}
    />
  );
}

// An empty tab, or a search that found nothing: what it is and how it fills.
function Empty(props: {
  kind: keyof typeof MARKS;
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <Mark kind={props.kind} />
      <p className="text-[17px] font-semibold">{props.title}</p>
      {props.detail === undefined ? null : (
        <p className="max-w-sm text-[15px] text-ink-muted">{props.detail}</p>
      )}
      {props.action}
    </div>
  );
}

const SECONDARY = `${PILL} cursor-pointer border-[1.5px] border-hairline-strong hover:text-select`;

// Owner, 2026-12-03: Saved, Notes and History search with a plain GET form, so it works
// without script; Audio has nothing to search.
function Search({ tab, query }: { tab: Tab; query: string }) {
  return (
    <form
      method="get"
      action="/library"
      role="search"
      className="flex items-center gap-3"
    >
      <input type="hidden" name="tab" value={tab.tab} />
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">Search {tab.name.toLowerCase()}</span>
        <Glyph
          path="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4"
          className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-ink-muted"
        />
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={QUERY_MAX}
          placeholder={
            tab.tab === "notes"
              ? "Search your notes"
              : "Search by title or source"
          }
          className="h-12 w-full rounded-full border-[1.5px] border-hairline bg-card pr-4 pl-11 text-[15px] placeholder:text-ink-muted focus:border-select focus:outline-none"
        />
      </label>
      {query === "" ? null : (
        <Link href={tab.href} className="shrink-0 text-sm font-semibold">
          Clear search
        </Link>
      )}
    </form>
  );
}

const countOf = (n: number) =>
  n === LIBRARY_LIMIT ? `${String(LIBRARY_LIMIT)}+` : String(n);

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  const chosen = await preferences().get(actor.userId);
  if (chosen === null) redirect("/onboarding");
  const params = await searchParams;
  const tab = TABS.find((t) => t.tab === params["tab"]) ?? TABS[0];
  const query =
    typeof params["q"] === "string" ? params["q"].slice(0, QUERY_MAX) : "";
  // Back from a reader opened here: ask about what it showed (ADR-0018).
  const askId = parseReading(
    typeof params["ask"] === "string" ? params["ask"] : undefined,
  );
  const ask = askId === null ? null : { itemId: askId };
  const view = await libraryView(actor.userId, query);
  const { counts } = view;
  return (
    <main className="px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pt-10 lg:pr-8 lg:pb-[72px] lg:pl-[14.5rem]">
      <TabBar current="library" firstName={chosen.firstName} />
      <div className="mx-auto flex max-w-[1120px] flex-col gap-6 lg:gap-7">
        {/* Owner, 2026-12-03: the header counts what's kept. */}
        <header className="flex items-center gap-4 lg:gap-5">
          <span
            aria-hidden="true"
            className="flex size-16 shrink-0 items-center justify-center rounded-[20px] bg-(--databases-tint) text-(--databases-line) lg:size-20 lg:rounded-3xl"
          >
            <Glyph path="M5 4v16M9 4v16M13 5l4 15" className="size-8" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[32px] leading-[1.05] font-bold tracking-[-0.03em] lg:text-[40px]">
              Library
            </h1>
            <p className="mt-1.5 text-base text-ink-muted tabular-nums">
              {countOf(counts.saved)} saved · {countOf(counts.notes)}{" "}
              {counts.notes === 1 ? "note" : "notes"} · {counts.audio} audio
            </p>
          </div>
          {/* ADR-0064: on phones the Library is reached from Profile. */}
          <Link
            href="/profile"
            className="flex h-10 shrink-0 items-center rounded-full border border-hairline px-4 text-sm font-semibold text-ink-soft lg:hidden"
          >
            Profile
          </Link>
        </header>

        {/* P2-W9-S05 (Q-P2-17, wireframe 08); owner, 2026-12-03: the review queue is a
          banner over every tab, shown only when concepts are due. */}
        {view.reviewMinutes === null ? null : (
          <ReviewBanner due={view.due} minutes={view.reviewMinutes} />
        )}

        <nav
          aria-label="Library sections"
          className="grid grid-cols-4 gap-1 rounded-[14px] bg-well p-1 sm:flex sm:self-start"
        >
          {TABS.map((t) => (
            <Link
              key={t.tab}
              href={t.href}
              aria-current={t.tab === tab.tab ? "page" : undefined}
              className={`flex h-11 items-center justify-center rounded-[10px] px-2 text-[15px] sm:px-5 ${t.tab === tab.tab ? "bg-lift font-semibold text-ink shadow-card" : "font-medium text-ink-soft hover:text-ink"}`}
            >
              {t.name}
            </Link>
          ))}
        </nav>

        <section
          id={tab.id}
          aria-labelledby={`${tab.id}-heading`}
          className="flex scroll-mt-6 flex-col gap-4"
        >
          <h2 id={`${tab.id}-heading`} className="sr-only">
            {tab.name === "Audio" ? "Audio queue" : tab.name}
          </h2>
          {tab.tab === "audio" ? null : <Search tab={tab} query={query} />}
          <Panel tab={tab} view={view} query={query} />
        </section>
      </div>
      {/* Answering comes back to this tab and search (owner, 2026-12-03). */}
      <ReturnPrompt
        initialAsk={ask}
        back={
          tab.tab === "audio"
            ? tab.href
            : libraryHref({ tab: tab.tab, q: query })
        }
      >
        {null}
      </ReturnPrompt>
    </main>
  );
}

function ReviewBanner({
  due,
  minutes,
}: {
  due: LibraryView["due"];
  minutes: number;
}) {
  return (
    <section
      id="review-queue"
      aria-labelledby="review-heading"
      className="flex scroll-mt-6 flex-wrap items-center gap-x-5 gap-y-4 rounded-3xl bg-(--review-tint) px-5 py-5 lg:px-7 lg:py-6"
    >
      <Cube family="review" className="size-14 shrink-0" />
      <div className="min-w-0 flex-[1_1_240px]">
        <h2
          id="review-heading"
          className="text-[20px] leading-tight font-bold tracking-[-0.015em] lg:text-[22px]"
        >
          <span aria-hidden="true" className="text-(--review-line)">
            ◆{" "}
          </span>
          {due.length === 1 ? "1 concept" : `${String(due.length)} concepts`}{" "}
          due · about {minutes} min
        </h2>
        <ul
          aria-label="Due for review"
          className="mt-2.5 flex flex-wrap gap-1.5"
        >
          {due.map((concept) => (
            <li
              key={concept.conceptId}
              className="rounded-full bg-page/70 px-3 py-1 text-[13px] font-medium text-ink-soft"
            >
              {concept.name}
            </li>
          ))}
        </ul>
      </div>
      <form action={startReviewAction} className="w-full sm:w-auto">
        <button
          type="submit"
          className="flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-[26px] text-base font-semibold text-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select sm:w-auto"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5">
            <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
          </svg>
          Start review
        </button>
      </form>
    </section>
  );
}

// The open tab's list, or what it says when there's nothing in it.
function Panel({
  tab,
  view,
  query,
}: {
  tab: Tab;
  view: LibraryView;
  query: string;
}) {
  // Where what's done here comes back to: this tab, search and all.
  const place: LibraryPlace | null =
    tab.tab === "audio" ? null : { tab: tab.tab, q: query };
  // P4-W23-S01 (§5I): the audio queue, played by the global player.
  if (place === null)
    return (
      <Card>
        <AudioQueue initial={view.audio} />
      </Card>
    );
  const noMatch = (kind: keyof typeof MARKS) => (
    <Card>
      <Empty
        kind={kind}
        title={`Nothing matches “${query}”.`}
        action={
          <Link href={tab.href} className={SECONDARY}>
            Clear search
          </Link>
        }
      />
    </Card>
  );
  const toFeed = (
    <Link href="/" className={SECONDARY}>
      Go to your feed
    </Link>
  );
  if (tab.tab === "saved") {
    if (view.saved.length === 0)
      return query !== "" ? (
        noMatch("saved")
      ) : (
        <Card>
          <Empty
            kind="saved"
            title="Nothing saved yet."
            detail="Save an article from its card and it waits here."
            action={toFeed}
          />
        </Card>
      );
    return (
      <Card>
        <ul className="divide-y divide-hairline">
          {view.saved.map((item) => (
            <Row
              key={item.itemId}
              kind="saved"
              title={item.articleTitle}
              meta={
                item.minutes === null
                  ? item.sourceName
                  : `${item.sourceName} · ${String(item.minutes)} min`
              }
            >
              <Completed item={item} />
              <ReadLink item={item} place={place} />
              <form action={libraryUnsaveAction}>
                <input type="hidden" name="itemId" value={item.itemId} />
                <input type="hidden" name="back" value={libraryHref(place)} />
                <button
                  type="submit"
                  aria-label={`Unsave ${item.articleTitle}`}
                  className={SECONDARY}
                >
                  Unsave
                </button>
              </form>
            </Row>
          ))}
        </ul>
      </Card>
    );
  }
  if (tab.tab === "notes") {
    if (view.notes.length === 0)
      return query !== "" ? (
        noMatch("note")
      ) : (
        <Card>
          <Empty
            kind="note"
            title="No notes yet. Add one from the note icon while you read."
          />
        </Card>
      );
    return (
      // P2-W7-S04 (§5I, Q-P2-01): your notes, newest edit first; each edited by its own
      // id, so a note written on a section before ADR-0058 is still yours to edit.
      <Card>
        <ul className="divide-y divide-hairline">
          {view.notes.map((note) => (
            <li
              key={note.noteId}
              className="relative flex gap-3.5 py-4 pr-16 pl-4 sm:pl-5"
            >
              <Mark kind="note" />
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <p className="text-base leading-snug font-semibold">
                    {note.articleTitle}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-muted">
                    {note.sourceName}
                  </p>
                </div>
                <p className="border-l-[3px] border-(--system-design-left) pl-3.5 text-[15px] leading-[1.5] whitespace-pre-line text-ink-soft">
                  {note.body}
                </p>
                <div className="flex">
                  <NoteLink note={note} place={place} />
                </div>
                <NoteBox
                  on={{ noteId: note.noteId }}
                  about={note.articleTitle}
                  note={note.body}
                  back={libraryHref(place)}
                  at="top-4 right-4"
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  // "History", not "Finished" (owner, 2026-10-26): it lists what you've opened or
  // completed (ADR-0058).
  if (view.history.length === 0)
    return query !== "" ? (
      noMatch("read")
    ) : (
      <Card>
        <Empty
          kind="read"
          title="Nothing here yet."
          detail="Articles you open or complete are listed here, newest first."
          action={toFeed}
        />
      </Card>
    );
  return (
    <Card>
      <ul className="divide-y divide-hairline">
        {view.history.map((item) => (
          <Row
            key={item.itemId}
            kind="read"
            title={item.articleTitle}
            meta={item.sourceName}
          >
            <Completed item={item} />
            <ReadLink item={item} place={place} />
          </Row>
        ))}
      </ul>
    </Card>
  );
}
