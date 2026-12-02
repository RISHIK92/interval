"use client";

import { ReelsResponse } from "@interval/api-client";
import type { ReelViewBody } from "@interval/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { feedItems, mountedItems, newSessionId, sessionFor } from "./feed";
import type { FeedItem, ReelRecord } from "./feed";
import { postJson } from "./post";
import { QuizCard } from "./QuizCard";
import { CaughtUp } from "./CaughtUp";
import { ReelPlayer, ReelSkeleton } from "./ReelPlayer";

// The share of an item on screen that makes it the one playing.
const IN_VIEW = 0.6;
// The visit's session id, kept in its history entry: a reload of the page keeps the
// entry's state, a new visit to Reels is a new entry without it.
const SESSION_STATE = "ivReelsSession";

function useSession(): string | null {
  const [session, setSession] = useState<string | null>(null);
  useEffect(() => {
    const state: unknown = window.history.state;
    const entry =
      typeof state === "object" && state !== null
        ? (state as Record<string, unknown>)
        : {};
    const kept = entry[SESSION_STATE];
    const id = sessionFor(typeof kept === "string" ? kept : null, () =>
      newSessionId(crypto),
    );
    if (id !== kept)
      try {
        // Next keeps its own keys beside ours (copyNextJsInternalHistoryState).
        window.history.replaceState({ ...entry, [SESSION_STATE]: id }, "");
      } catch (e) {
        // Not kept: a reload would start a new visit; the feed works the same.
        console.error("reels session not kept", e);
      }
    // The id comes from the history entry once, after mount, like any external value.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(id);
  }, []);
  return session;
}

type Loaded =
  { at: "loading" } | { at: "failed" } | { at: "ready"; items: FeedItem[] };

// The Reels feed (ADR-0064): full-height items snapping one at a time; the one at least
// 60% on screen plays, the next two reels are mounted to preload, and a quiz card
// closes each window.
export function ReelsFeed() {
  const session = useSession();
  const [loaded, setLoaded] = useState<Loaded>({ at: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);
  // Each reel's record, kept while its player is dropped and made again.
  const [records] = useState(() => new Map<string, ReelRecord>());

  useEffect(() => {
    if (session === null) return;
    const abort = new AbortController();
    fetch(`/api/reels?session=${encodeURIComponent(session)}`, {
      signal: abort.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`/api/reels: HTTP ${String(res.status)}`);
        const { reels, quizAfter } = ReelsResponse.parse(await res.json());
        setLoaded({ at: "ready", items: feedItems(reels, quizAfter) });
      })
      .catch((e: unknown) => {
        if (abort.signal.aborted) return;
        console.error("reels feed", e);
        setLoaded({ at: "failed" });
      });
    return () => {
      abort.abort();
    };
  }, [session, attempt]);

  const items = loaded.at === "ready" ? loaded.items : null;
  // Which item is on screen: the one at least 60% visible.
  useEffect(() => {
    const root = scroller.current;
    if (root === null || items === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting && entry.intersectionRatio >= IN_VIEW)
            setActive(Number((entry.target as HTMLElement).dataset["item"]));
      },
      { root, threshold: IN_VIEW },
    );
    for (const el of root.querySelectorAll("[data-item]")) observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [items]);

  // ↑/↓ or k/j move one item, as a swipe would.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input, textarea")
      )
        return;
      const step =
        e.key === "ArrowDown" || e.key === "j"
          ? 1
          : e.key === "ArrowUp" || e.key === "k"
            ? -1
            : 0;
      const root = scroller.current;
      if (step === 0 || root === null) return;
      e.preventDefault();
      const shown = [
        ...root.querySelectorAll<HTMLElement>("[data-item]"),
      ].filter((el) => !el.hidden);
      // The next shown item past the active one (which may itself be hidden: a
      // dropped quiz card), or the last before it.
      const index = (el: HTMLElement) => Number(el.dataset["item"]);
      const target =
        step > 0
          ? shown.find((el) => index(el) > active)
          : shown.findLast((el) => index(el) < active);
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target?.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [active]);

  // Views go out as they happen; a quiz card waits for those in flight, so the server
  // knows what the window's viewer watched before it picks a question.
  const pending = useRef(new Set<Promise<unknown>>());
  const onView = useCallback((body: ReelViewBody) => {
    const sent: Promise<unknown> = postJson("/api/reels/view", body)
      .catch((e: unknown) => {
        console.error("reel view", body.slug, body.event, e);
      })
      .finally(() => {
        pending.current.delete(sent);
      });
    pending.current.add(sent);
  }, []);
  const viewsSent = useCallback(
    () => Promise.allSettled([...pending.current]),
    [],
  );
  const onNone = useCallback((slot: number) => {
    setGone((was) => new Set(was).add(slot));
  }, []);

  const mounted = useMemo(
    () => (items === null ? new Set<number>() : mountedItems(items, active)),
    [items, active],
  );

  if (session === null || loaded.at === "loading")
    return (
      <div className={`${HEIGHT} flex items-center justify-center lg:py-5`}>
        <ReelSkeleton />
      </div>
    );
  if (loaded.at === "failed")
    return (
      <Centered>
        <p role="alert">Reels didn&apos;t load.</p>
        <button
          type="button"
          className="rounded-full border border-hairline bg-page px-4 py-2 text-sm font-semibold"
          onClick={() => {
            setLoaded({ at: "loading" });
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </Centered>
    );
  if (loaded.items.length === 0)
    return (
      <Centered>
        <p>No reels yet. New ones come every day.</p>
      </Centered>
    );
  return (
    <div
      ref={scroller}
      className={`${HEIGHT} snap-y snap-mandatory overflow-y-auto overscroll-contain`}
    >
      {loaded.items.map((item, i) => {
        const hidden = item.kind === "quiz" && gone.has(item.slot);
        return (
          <div
            key={
              item.kind === "reel"
                ? `r${item.reel.slug}`
                : `q${String(item.slot)}`
            }
            data-item={i}
            hidden={hidden}
            className="flex h-full snap-start snap-always items-center justify-center lg:py-5"
          >
            {item.kind === "quiz" ? (
              hidden ? null : (
                <QuizCard
                  session={session}
                  slot={item.slot}
                  slugs={item.slugs}
                  active={active === i}
                  viewsSent={viewsSent}
                  onNone={onNone}
                />
              )
            ) : mounted.has(i) ? (
              <ReelPlayer
                reel={item.reel}
                session={session}
                active={active === i}
                muted={muted}
                onMuted={setMuted}
                onView={onView}
                records={records}
              />
            ) : (
              <p className="text-ink-muted">{item.reel.name}</p>
            )}
          </div>
        );
      })}
      {/* Owner, 2026-12-02: past the last reel, the visit's end and the ways on. */}
      <div
        data-item={loaded.items.length}
        className="flex h-full snap-start snap-always items-center justify-center lg:py-5"
      >
        <CaughtUp
          session={session}
          active={active === loaded.items.length}
          viewsSent={viewsSent}
        />
      </div>
    </div>
  );
}

// The feed fills the screen above the phone tab bar (61 px: its icon, label and
// padding, plus the home indicator's inset); on wide screens the sidebar is beside it.
const HEIGHT = "h-[calc(100dvh-61px-env(safe-area-inset-bottom))] lg:h-dvh";

function Centered({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${HEIGHT} flex flex-col items-center justify-center gap-3 px-4 text-center`}
    >
      {children}
    </div>
  );
}
