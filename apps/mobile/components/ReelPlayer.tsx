import { type Reel, reelPredictKey } from "@interval/api-client";
import { playback, type Published, watched } from "@interval/video-core";
import {
  DisplayListNative,
  type Families,
} from "@interval/video-render-native";
import { useFonts } from "expo-font";
import { type AudioPlayer, createAudioPlayer } from "expo-audio";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import monoBold from "../assets/fonts/JetBrainsMono-Bold.ttf";
import monoRegular from "../assets/fonts/JetBrainsMono-Regular.ttf";
import kalamBold from "../assets/fonts/Kalam-Bold.ttf";
import kalamRegular from "../assets/fonts/Kalam-Regular.ttf";
import outfitBold from "../assets/fonts/Outfit-Bold.ttf";
import outfitRegular from "../assets/fonts/Outfit-Regular.ttf";
import { listen, setAppAudioMode } from "../lib/listen";
import {
  answerReel,
  beatAudio,
  readPublished,
  type ReelVisit,
} from "../lib/reels";
import { useListen } from "./MiniPlayer";
import { useColors } from "./theme";

// ADR-0064: one reel, played live from its published spec, timing and per-beat audio.
// The clock is the picture's; each beat's audio starts at the beat's start. It plays
// only while it's the one in view, and reports what was watched (DB-5) into the visit,
// which keeps it across the list's virtualization.

const PROGRESS_EVERY_MS = 5000;
// A predict beat holds just before its answer shows, until a tap.
const HOLD_BEFORE_ANSWER_S = 0.05;

// The videos' own fonts (owner, 2026-12-02), cut to one file per weight from the files
// core's measure() is made from, so the text fits as measured. Each registers under its
// file's name.
const FONT_FILES = {
  "Outfit-Regular": outfitRegular,
  "Outfit-Bold": outfitBold,
  "JetBrainsMono-Regular": monoRegular,
  "JetBrainsMono-Bold": monoBold,
  "Kalam-Regular": kalamRegular,
  "Kalam-Bold": kalamBold,
};
const FAMILIES: Families = {
  sans: { 400: "Outfit-Regular", 700: "Outfit-Bold" },
  mono: { 400: "JetBrainsMono-Regular", 700: "JetBrainsMono-Bold" },
  hand: { 400: "Kalam-Regular", 700: "Kalam-Bold" },
};

// The reel audio shares the app's audio mode with Listen; set once it has been.
let moded = false;

type Look = { theme: "light" | "dark"; reducedMotion: boolean };

type Props = {
  reel: Reel;
  visit: ReelVisit;
  // The item in view.
  visible: boolean;
  // The tab focused and the app in front.
  inFront: boolean;
  // About to be swiped to (or just left): its files and first beat's audio are ready.
  near: boolean;
  look: Look;
  width: number;
  height: number;
};

const report = (what: string) => (error: unknown) => {
  console.warn(`${what}: not sent`, error);
};

export function ReelPlayer({
  reel,
  visit,
  visible,
  inFront,
  near,
  look,
  width,
  height,
}: Props) {
  const c = useColors();
  // Until the fonts load (or if they fail), the text is in the system font.
  const [fontsLoaded, fontsError] = useFonts(FONT_FILES);
  useEffect(() => {
    if (fontsError !== null) console.error("reel fonts", fontsError);
  }, [fontsError]);
  const active = visible && inFront;
  const watch = visit.watch(reel.slug);
  const [published, setPublished] = useState<Published | "failed" | null>(null);
  const wanted = active || near;
  useEffect(() => {
    if (!wanted || published !== null) return;
    let live = true;
    readPublished(reel)
      .then((read) => {
        if (live) setPublished(read);
      })
      .catch((error: unknown) => {
        console.warn(`reel ${reel.slug}: not read`, error);
        if (live) setPublished("failed");
      });
    return () => {
      live = false;
    };
  }, [wanted, published, reel]);

  const show = useMemo(() => {
    if (published === null || published === "failed") return null;
    try {
      return playback(published, look);
    } catch (error) {
      console.warn(`reel ${reel.slug}: not playable`, error);
      return "failed" as const;
    }
  }, [published, look, reel.slug]);
  const timing = show === null || show === "failed" ? null : show.timing;

  const [t, setT] = useState(watch.clock);
  const [paused, setPaused] = useState(false);
  // The predict beat holding the reel for an answer.
  const [held, setHeld] = useState<string | null>(null);

  const view = (event: "progress" | "started" | "finished" | "skipped") => {
    visit.view({
      slug: reel.slug,
      version: reel.version,
      played: watch.coverage.played(),
      reached: watch.coverage.reached,
      event,
    });
  };
  // The latest view(), for effects that shouldn't rerun when it changes.
  const viewRef = useRef(view);
  viewRef.current = view;

  // Players only for the beats about to sound: the one under the clock and the next
  // while in view, the first one while near; the rest are let go.
  const players = useRef(new Map<string, AudioPlayer>());
  const sounding = useRef<string | null>(null);
  const keep = (ids: string[]) => {
    for (const [id, player] of players.current)
      if (!ids.includes(id)) {
        if (sounding.current === id) sounding.current = null;
        player.remove();
        players.current.delete(id);
      }
    for (const id of ids) {
      const uri = beatAudio(reel, id);
      if (uri !== null && !players.current.has(id))
        players.current.set(id, createAudioPlayer({ uri }));
    }
  };
  const around = (at: number): string[] => {
    if (timing === null) return [];
    const at0 = Math.max(
      0,
      timing.beats.findLastIndex((b) => b.start <= at),
    );
    return timing.beats.slice(at0, at0 + 2).map((b) => b.id);
  };
  const keepRef = useRef(keep);
  keepRef.current = keep;
  useEffect(() => {
    const first = timing?.beats[0]?.id;
    keepRef.current(
      active ? around(watch.clock) : near && first !== undefined ? [first] : [],
    );
    // around() reads this render's timing and the watch's clock.
  }, [timing, active, near]);
  useEffect(
    () => () => {
      keepRef.current([]);
    },
    [],
  );

  const silence = () => {
    const now = sounding.current;
    if (now !== null) players.current.get(now)?.pause();
    sounding.current = null;
  };
  // The beat under the clock sounds from where the clock is; the others are quiet.
  const sound = (at: number) => {
    if (timing === null) return;
    const beat = timing.beats.findLast((b) => b.start <= at);
    if (beat === undefined || beat.id === sounding.current) return;
    silence();
    keep(around(at));
    const player = players.current.get(beat.id);
    if (player === undefined) return;
    sounding.current = beat.id;
    player.seekTo(Math.max(0, at - beat.start)).then(() => {
      // Still this beat's turn (not paused, swiped or past it meanwhile).
      if (sounding.current === beat.id) player.play();
    }, report("seek"));
  };

  // Listen started from the mini-player while this one plays: it gives way.
  const listening = useListen().playing;
  const wasListening = useRef(listening);
  useEffect(() => {
    if (listening && !wasListening.current && active) setPaused(true);
    wasListening.current = listening;
  }, [listening, active]);
  // A pause is for this viewing: back in view, it plays.
  useEffect(() => {
    if (!active) setPaused(false);
  }, [active]);

  const total = timing?.total ?? 0;
  const playing =
    active && !paused && held === null && timing !== null && t < total;
  useEffect(() => {
    if (!playing || show === null || show === "failed") return;
    if (!moded)
      setAppAudioMode().then(() => {
        moded = true;
      }, report("audio mode"));
    const shared = listen();
    if (shared.snapshot().playing)
      shared.toggle().catch(report("listen pause"));
    if (!watch.sent.started) {
      watch.sent.started = true;
      viewRef.current("started");
    }
    const holds = show.predicts.flatMap((p) => {
      const beat = show.timing.beats.find((b) => b.id === p.beat);
      return beat === undefined ||
        watch.answered.has(p.beat) ||
        watch.passed.has(p.beat)
        ? []
        : [
            {
              beat: p.beat,
              at: beat.start + beat.duration / 2 - HOLD_BEFORE_ANSWER_S,
            },
          ];
    });
    // Timed by the frames' own clock (ms); the first frame only sets the start.
    let last: number | null = null;
    let reported = 0;
    // Seconds played again (the reel looped) add nothing: progress only when they grow.
    let reportedPlayed = watch.coverage.played();
    let frame = 0;
    const tick = (now: number) => {
      if (last === null) {
        last = now;
        reported = now;
        frame = requestAnimationFrame(tick);
        return;
      }
      const from = watch.clock;
      const step = (now - last) / 1000;
      last = now;
      const hold = holds.find(
        (h) =>
          !watch.answered.has(h.beat) && from < h.at && h.at <= from + step,
      );
      const to = Math.min(hold?.at ?? from + step, show.timing.total);
      watch.coverage.add(from, to);
      watch.clock = to;
      setT(to);
      sound(to);
      if (now - reported >= PROGRESS_EVERY_MS) {
        reported = now;
        if (watch.coverage.played() > reportedPlayed) {
          reportedPlayed = watch.coverage.played();
          viewRef.current("progress");
        }
      }
      if (hold !== undefined) {
        setHeld(hold.beat);
        return;
      }
      if (to >= show.timing.total) {
        if (!watch.sent.finished) {
          watch.sent.finished = true;
          viewRef.current("finished");
        }
        // A finished reel loops back to its start (owner, 2026-12-02). Silenced first,
        // so the first beat's narration starts again even when it was the last one.
        silence();
        watch.clock = 0;
        setT(0);
        sound(0);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      silence();
    };
    // Restarted only when playing starts or the reel's look changes: sound() and
    // silence() read refs and this show's timing.
  }, [playing, show]);

  // Left: swiped away (or gone) before it was watched is skipped, once; out of view
  // for another tab or the app in the background, it's only progress.
  const wasActive = useRef(false);
  const leave = (gone: boolean) => {
    wasActive.current = false;
    if (!watch.sent.started || watch.sent.finished) return;
    const seen = watch.coverage;
    if (
      gone &&
      !watch.sent.skipped &&
      !watched(seen.played(), seen.reached, reel.seconds)
    ) {
      watch.sent.skipped = true;
      viewRef.current("skipped");
    } else viewRef.current("progress");
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (active) wasActive.current = true;
    else if (wasActive.current) leaveRef.current(!visible);
  }, [active, visible]);
  useEffect(
    () => () => {
      if (wasActive.current) leaveRef.current(true);
    },
    [],
  );

  const choose = (id: string) => {
    const split = id.lastIndexOf(":");
    const beat = id.slice(0, split);
    const chosen = Number(id.slice(split + 1));
    const bt = timing?.beats.find((b) => b.id === beat);
    // Once per beat, and only before its answer shows.
    if (
      bt === undefined ||
      watch.answered.has(beat) ||
      watch.clock >= bt.start + bt.duration / 2
    )
      return;
    watch.answered.add(beat);
    answerReel({
      session: visit.session,
      slot: null,
      key: reelPredictKey(reel.slug, beat),
      chosen,
    }).catch(report("reel answer"));
    if (held === beat) setHeld(null);
  };

  const tap = () => {
    if (held !== null) {
      // Passed over without an answer: the reveal plays on.
      watch.passed.add(held);
      setHeld(null);
      return;
    }
    setPaused((p) => !p);
  };

  const list = show === null || show === "failed" ? null : show.frameAt(t);
  const failed = show === "failed" || published === "failed";
  return (
    <View
      style={{ width, height, backgroundColor: list?.background ?? c.page }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          list === null
            ? `${reel.name}. ${failed ? "Couldn't load" : "Loading"}`
            : held !== null
              ? `${reel.name}. Waiting for your answer; tap to see it`
              : playing
                ? `${reel.name}. Pause`
                : `${reel.name}. Play`
        }
        onPress={tap}
        style={styles.fill}
      >
        {list === null ? (
          failed ? (
            <View style={styles.centre}>
              <Text style={{ color: c["ink-muted"] }}>
                {"Couldn't load this reel."}
              </Text>
            </View>
          ) : (
            <ReelSkeleton reducedMotion={look.reducedMotion} label={null} />
          )
        ) : (
          <DisplayListNative
            list={list}
            onChoose={choose}
            {...(fontsLoaded ? { families: FAMILIES } : {})}
          />
        )}
      </Pressable>
      <View pointerEvents="none" style={styles.caption}>
        <Text style={[styles.name, { color: c.ink }]}>{reel.name}</Text>
        <Text
          style={[
            styles.tag,
            { backgroundColor: c.well, color: c["ink-muted"] },
          ]}
        >
          AI video
        </Text>
        {paused && active ? (
          <Text style={{ color: c["ink-muted"] }}>Paused</Text>
        ) : null}
      </View>
    </View>
  );
}

// While a reel or the feed loads: quiet blocks where the explainer's title, lines and
// picture will be, pulsing unless the viewer asked for less motion.
// Inside a reel the reel's own label says it's loading, so the skeleton has none there.
export function ReelSkeleton({
  reducedMotion,
  label,
}: {
  reducedMotion: boolean;
  label: string | null;
}) {
  const c = useColors();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reducedMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [pulse, reducedMotion]);
  const block = { backgroundColor: c.hairline, opacity: pulse };
  return (
    <View
      {...(label === null
        ? {}
        : {
            accessible: true,
            accessibilityRole: "progressbar" as const,
            accessibilityLabel: label,
            accessibilityState: { busy: true },
            accessibilityLiveRegion: "polite" as const,
          })}
      style={[styles.skeleton, { backgroundColor: c.well }]}
    >
      <Animated.View style={[block, styles.skeletonTitle]} />
      <Animated.View style={[block, styles.skeletonLine]} />
      <Animated.View style={[block, styles.skeletonLine, { width: "80%" }]} />
      <Animated.View style={[block, styles.skeletonPicture]} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { flex: 1, alignItems: "center", justifyContent: "center" },
  caption: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  name: { fontWeight: "600", flexShrink: 1 },
  skeleton: { flex: 1, justifyContent: "center", gap: 12, padding: 32 },
  skeletonTitle: { height: 28, width: "75%", borderRadius: 12 },
  skeletonLine: { height: 16, width: "100%", borderRadius: 8 },
  skeletonPicture: { height: 128, marginTop: 16, borderRadius: 16 },
  tag: {
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
  },
});
