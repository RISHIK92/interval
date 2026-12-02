"use client";

import { reelPredictKey } from "@interval/api-client";
import type { Reel, ReelAnswerBody, ReelViewBody } from "@interval/api-client";
import { playback } from "@interval/video-core";
import type { Published } from "@interval/video-core";
import { DisplayListSvg, fontFaceCss } from "@interval/video-render-web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { beatAt, holdIn, recordFor, revealAt } from "./feed";
import type { ReelRecord } from "./feed";
import { postJson } from "./post";
import { audioFiles, loadPublished } from "./published";

const FONT_CSS = fontFaceCss("/fonts");
// A frame after a long gap (a background tab) moves the clock this much at most.
const MAX_STEP = 0.25;
// The narration may drift from the clock this far before it is put back.
const AUDIO_DRIFT = 0.3;

type Look = { theme: "light" | "dark"; reducedMotion: boolean };

// The app's theme (the <html> data-theme from the theme cookie), the device's when
// "system"; and the device's reduced-motion setting.
function currentLook(): Look {
  const chosen = document.documentElement.dataset["theme"];
  const dark =
    chosen === "dark" ||
    (chosen !== "light" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  return {
    theme: dark ? "dark" : "light",
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches,
  };
}

function useLook(): Look | null {
  const [look, setLook] = useState<Look | null>(null);
  useEffect(() => {
    const update = () => {
      setLook(currentLook());
    };
    update();
    const queries = [
      window.matchMedia("(prefers-color-scheme: dark)"),
      window.matchMedia("(prefers-reduced-motion: reduce)"),
    ];
    for (const q of queries) q.addEventListener("change", update);
    return () => {
      for (const q of queries) q.removeEventListener("change", update);
    };
  }, []);
  return look;
}

// One reel, played live from its spec and audio (ADR-0064). Mounted ahead of view, it
// loads its files and audio so a swipe to it is instant; it plays only while `active`.
export function ReelPlayer({
  reel,
  session,
  active,
  muted,
  onMuted,
  onView,
  records,
}: {
  reel: Reel;
  session: string;
  active: boolean;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  onView: (body: ReelViewBody) => void;
  // The feed's records of its reels, kept while this player is dropped and remade.
  records: Map<string, ReelRecord>;
}) {
  const [published, setPublished] = useState<Published | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const look = useLook();
  const [t, setT] = useState(0);
  // The viewer's wish to play; it plays when also in view and not held.
  const [wantPlay, setWantPlay] = useState(true);
  const [held, setHeld] = useState<string | null>(null);
  const tRef = useRef(0);
  // Predict beats played past without an answer, this mount.
  const released = useRef(new Set<string>());

  useEffect(() => {
    const abort = new AbortController();
    loadPublished(reel, abort.signal).then(setPublished, (e: unknown) => {
      if (abort.signal.aborted) return;
      console.error("reel failed to load", reel.slug, e);
      setPublished("error");
    });
    return () => {
      abort.abort();
    };
  }, [reel, attempt]);

  const engine = useMemo(() => {
    if (published === null || published === "error" || look === null)
      return null;
    try {
      return playback(published, look);
    } catch (e) {
      console.error("reel spec failed to play", reel.slug, e);
      return "error" as const;
    }
  }, [published, look, reel.slug]);
  const ready = engine !== null && engine !== "error" ? engine : null;
  const total = ready?.timing.total ?? reel.seconds;
  const record = useMemo(
    () =>
      ready === null ? null : recordFor(records, reel, ready.timing.total),
    [ready, records, reel],
  );

  // The voiced beats' audio, preloaded as soon as the reel is mounted and released
  // when it's dropped. Made in an effect (not during render) so a development
  // double-mount doesn't leave the reel holding released elements.
  const audios = useRef(new Map<string, HTMLAudioElement>());
  const sounding = useRef<string | null>(null);
  const mutedNow = useRef(muted);
  useEffect(() => {
    const made = new Map<string, HTMLAudioElement>();
    for (const [beat, src] of audioFiles(reel)) {
      const a = new Audio();
      a.preload = "auto";
      a.muted = mutedNow.current;
      a.src = src;
      made.set(beat, a);
    }
    audios.current = made;
    return () => {
      for (const a of made.values()) {
        a.pause();
        a.removeAttribute("src");
        a.load();
      }
      audios.current = new Map();
      sounding.current = null;
    };
  }, [reel]);
  useEffect(() => {
    mutedNow.current = muted;
    for (const a of audios.current.values()) a.muted = muted;
  }, [muted]);

  const playAudio = useCallback(
    (a: HTMLAudioElement) => {
      a.play().catch((e: unknown) => {
        const name = e instanceof DOMException ? e.name : "";
        // The browser wants a tap before sound: play on, muted, until the viewer unmutes.
        if (name === "NotAllowedError") onMuted(true);
        // A pause before play() settled: expected while swiping.
        else if (name !== "AbortError") console.error("reel audio", e);
      });
    },
    [onMuted],
  );
  // Each beat's mp3 starts as the clock crosses its start and follows the clock.
  const syncAudio = useCallback(
    (at: number, on: boolean) => {
      const beat = on && ready !== null ? beatAt(ready.timing, at) : null;
      const map = audios.current;
      const want = beat !== null && map.has(beat.id) ? beat : null;
      const was = sounding.current;
      if (was !== null && was !== want?.id) map.get(was)?.pause();
      if (want !== null) {
        const a = map.get(want.id);
        if (a !== undefined) {
          if (was !== want.id) {
            // NaN while unloaded compares false: play it.
            if (!(a.duration <= want.offset)) {
              a.currentTime = want.offset;
              playAudio(a);
            }
          } else if (a.paused && !a.ended && !mutedNow.current) {
            // Refused before (no tap yet, so muted); unmuted now: sound at once.
            a.currentTime = want.offset;
            playAudio(a);
          } else if (
            !a.paused &&
            Math.abs(a.currentTime - want.offset) > AUDIO_DRIFT
          )
            a.currentTime = want.offset;
        }
      }
      sounding.current = want?.id ?? null;
    },
    [ready, playAudio],
  );

  const log = record?.log ?? null;
  const report = useCallback(
    (event: ReelViewBody["event"]) => {
      if (log === null) return;
      onView({
        session,
        slug: reel.slug,
        version: reel.version,
        ...log.totals(),
        event,
      });
    },
    [log, onView, reel.slug, reel.version, session],
  );

  // Leaving the reel (scrolled away, the page left) says how far it got; the page
  // hidden sends the seconds so far, as it may never come back.
  useEffect(() => {
    if (!active || log === null) return;
    const leave = () => {
      const event = log.left();
      if (event !== null) report(event);
    };
    const onHidden = () => {
      if (!document.hidden) return;
      const event = log.hidden();
      if (event !== null) report(event);
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onHidden);
      leave();
    };
  }, [active, log, report]);

  const running =
    active && wantPlay && held === null && ready !== null && record !== null;
  const predictBeats = useMemo(
    () => ready?.predicts.map((p) => p.beat) ?? [],
    [ready],
  );
  useEffect(() => {
    // An empty timing would loop on every frame.
    if (!running || ready.timing.total <= 0) return;
    // Answered beats (this mount or an earlier one) and released ones don't hold.
    const passed = {
      has: (beat: string) =>
        released.current.has(beat) || record.answered.has(beat),
    };
    let last: number | null = null;
    let frame = 0;
    const step = (now: number) => {
      const wall = last === null ? 0 : Math.min((now - last) / 1000, MAX_STEP);
      last = now;
      const from = tRef.current;
      let to = Math.min(from + wall, ready.timing.total);
      const hold = holdIn(ready.timing, predictBeats, passed, from, to);
      if (hold !== null) to = hold.at;
      for (const event of record.log.played(from, to, wall)) report(event);
      tRef.current = to;
      setT(to);
      if (hold !== null) {
        syncAudio(to, false);
        setHeld(hold.beat);
        return;
      }
      if (to >= ready.timing.total) {
        // A finished reel loops back to its start (owner, 2026-12-02). Silenced first,
        // so the first beat's narration starts again even when it was the last one.
        syncAudio(to, false);
        tRef.current = 0;
        setT(0);
        syncAudio(0, true);
        frame = requestAnimationFrame(step);
        return;
      }
      syncAudio(to, true);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A hidden tab stops the frames but not the audio: silence it, and the next frame
    // picks the narration up where the clock is.
    const onHidden = () => {
      if (document.hidden) syncAudio(tRef.current, false);
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      cancelAnimationFrame(frame);
      syncAudio(tRef.current, false);
    };
  }, [running, ready, record, predictBeats, report, syncAudio]);

  const release = (beat: string) => {
    released.current.add(beat);
    if (held === beat) setHeld(null);
  };

  const toggle = () => {
    if (ready === null) return;
    if (held !== null) {
      release(held);
      setWantPlay(true);
    } else setWantPlay(!wantPlay);
  };

  const onSurface = (e: MouseEvent<HTMLDivElement>) => {
    // A tap on a predict option answers it; it doesn't pause.
    if (e.target instanceof Element && e.target.closest("[data-choice]"))
      return;
    toggle();
  };

  // Pause-and-predict (ADR-0064): an answer, once per beat and before the reveal,
  // counts as practice for the concept.
  const onChoose = (id: string) => {
    if (ready === null || record === null) return;
    const cut = id.lastIndexOf(":");
    const beat = id.slice(0, cut);
    const chosen = Number(id.slice(cut + 1));
    const reveal = revealAt(ready.timing, beat);
    if (record.answered.has(beat) || reveal === null || tRef.current >= reveal)
      return;
    record.answered.add(beat);
    const body: ReelAnswerBody = {
      session,
      slot: null,
      key: reelPredictKey(reel.slug, beat),
      chosen,
    };
    postJson("/api/reels/answer", body).catch((e: unknown) => {
      console.error("reel predict answer", reel.slug, e);
    });
    release(beat);
    setWantPlay(true);
  };

  const list = ready?.frameAt(t) ?? null;
  const failed = published === "error" || engine === "error";
  // Held at a predict beat counts as paused: Play plays on to the answer.
  const paused = ready !== null && (!wantPlay || held !== null);
  return (
    <section
      aria-roledescription="reel"
      aria-label={reel.name}
      data-playing={running ? "" : undefined}
      className={FRAME}
      style={list === null ? undefined : { background: list.background }}
    >
      {list === null ? (
        failed ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p role="alert" className="text-ink">
              This reel didn&apos;t load.
            </p>
            <button
              type="button"
              className="rounded-full border border-hairline bg-page px-4 py-2 text-sm font-semibold text-ink"
              onClick={() => {
                setPublished(null);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : (
          <ReelSkeletonShapes label={`Loading ${reel.name}`} />
        )
      ) : (
        <div className="h-full w-full cursor-pointer" onClick={onSurface}>
          <DisplayListSvg list={list} onChoose={onChoose} fontCss={FONT_CSS} />
        </div>
      )}
      {ready === null ? null : (
        <>
          <div
            role="progressbar"
            aria-label={`${reel.name}: seconds played`}
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(t)}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-black/10"
          >
            <div
              className="h-full bg-white/80"
              style={{
                width: `${String(total > 0 ? (100 * t) / total : 0)}%`,
              }}
            />
          </div>
          {/* AI-1: the explainer is model-drafted, so the reel says so, in the AI tag's
            style and the Listen player's word. */}
          <span className="pointer-events-none absolute top-4 left-3 rounded-md bg-well px-1.5 py-0.5 text-xs font-semibold text-ink-muted">
            AI explainer
          </span>
          <div className="absolute top-3 right-3 flex gap-2">
            <ControlButton
              label={paused ? `Play ${reel.name}` : `Pause ${reel.name}`}
              onClick={toggle}
            >
              {paused ? (
                <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
              ) : (
                <path d="M8 5v14M16 5v14" />
              )}
            </ControlButton>
            <ControlButton
              label={muted ? "Unmute" : "Mute"}
              pressed={muted}
              onClick={() => {
                onMuted(!muted);
              }}
            >
              <path d="M4 9v6h4l5 4V5L8 9z" />
              {muted ? (
                <path d="M17 9l4 6M21 9l-4 6" />
              ) : (
                <path d="M17 8.5a5 5 0 0 1 0 7" />
              )}
            </ControlButton>
          </div>
          {held === null ? null : (
            <p
              role="status"
              className="pointer-events-none absolute inset-x-4 bottom-6 mx-auto w-fit rounded-full bg-black/60 px-4 py-2 text-center text-sm font-semibold text-white"
            >
              Pick an answer, or tap to see it
            </p>
          )}
        </>
      )}
    </section>
  );
}

// The reel's frame: the whole screen on a phone, a 9:16 card on wide screens, outlined
// there so a white reel doesn't melt into the page (owner, 2026-12-02).
const FRAME =
  "relative h-full w-full overflow-hidden bg-well lg:aspect-[9/16] lg:w-auto lg:max-w-full lg:rounded-3xl lg:border lg:border-hairline";

// While a reel or the feed loads: the reel's frame, with quiet blocks where the tag,
// the controls and the explainer's lines will be, so nothing jumps when it arrives.
export function ReelSkeleton() {
  return (
    <section className={FRAME}>
      <ReelSkeletonShapes label="Loading reels" />
    </section>
  );
}

function ReelSkeletonShapes({ label }: { label: string }) {
  const block = "bg-hairline motion-safe:animate-pulse";
  return (
    <div role="status" className="absolute inset-0">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        <div className={`absolute top-4 left-3 h-5 w-20 rounded-md ${block}`} />
        <div className="absolute top-3 right-3 flex gap-2">
          <div className={`size-10 rounded-full ${block}`} />
          <div className={`size-10 rounded-full ${block}`} />
        </div>
        <div className="absolute inset-x-8 top-1/3 flex flex-col gap-3">
          <div className={`h-7 w-3/4 rounded-xl ${block}`} />
          <div className={`h-4 w-full rounded-lg ${block}`} />
          <div className={`h-4 w-5/6 rounded-lg ${block}`} />
          <div className={`mt-4 h-32 w-full rounded-2xl ${block}`} />
        </div>
      </div>
    </div>
  );
}

function ControlButton(props: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.pressed}
      onClick={props.onClick}
      className="flex size-10 items-center justify-center rounded-full bg-black/45 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {props.children}
      </svg>
    </button>
  );
}
