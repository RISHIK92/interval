import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  FlatList,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ListViewToken,
} from "react-native";
import { ReelCaughtUp } from "../../components/ReelCaughtUp";
import { ReelPlayer, ReelSkeleton } from "../../components/ReelPlayer";
import { ReelQuizCard } from "../../components/ReelQuizCard";
import { useColors, useScheme } from "../../components/theme";
import {
  feedItems,
  newSession,
  type ReelItem,
  readReels,
  reelVisit,
} from "../../lib/reels";

// ADR-0064: Reels, in Library's tab. One reel per page, swiped vertically; a quiz card
// closes each window, and a caught-up card ends the feed (owner, 2026-12-02). The next
// two reels load ahead so a swipe is instant.

const AHEAD = 2;
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };
// The feed's pages: its reels and quiz cards, then the caught-up card.
type FeedPage = ReelItem | { kind: "caughtUp"; key: string };
const CAUGHT_UP: FeedPage = { kind: "caughtUp", key: "caught-up" };

// Each feed is for the visit it was read for.
type Feed =
  | { status: "loading" | "failed"; session: string | null }
  | { status: "ok"; session: string; items: ReelItem[] };

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (live) setReduced(on);
      })
      .catch((error: unknown) => {
        console.warn("reduce motion: not read", error);
      });
    const changed = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      live = false;
      changed.remove();
    };
  }, []);
  return reduced;
}

function useAppState(): string | null {
  const [state, setState] = useState<string | null>(
    AppState.currentState ?? null,
  );
  useEffect(() => {
    const changed = AppState.addEventListener("change", setState);
    return () => {
      changed.remove();
    };
  }, []);
  return state;
}

export default function ReelsScreen() {
  const c = useColors();
  const theme = useScheme();
  const reducedMotion = useReducedMotion();
  const look = useMemo(
    () => ({ theme, reducedMotion }),
    [theme, reducedMotion],
  );
  const focused = useIsFocused();
  const appState = useAppState();
  // Plays only in front ("inactive" too is a pause: a call, the app switcher).
  const front = focused && appState === "active";
  const window = useWindowDimensions();
  // The page is the list's own height (under the header, above the tab bar); the
  // window's until it's laid out.
  const [page, setPage] = useState<number | null>(null);
  const height = page ?? window.height;
  // One visit, one session (owner, ADR-0064: a new seed each time Reels opens): back on
  // the tab from another, or the app back in front, is a new visit with its own feed.
  const [visit, setVisit] = useState(() => reelVisit(newSession()));
  // Left (state, not a ref): back in front, the old visit's reels must not play for the
  // render before the new visit replaces them.
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (!focused || appState === "background") setLeft(true);
    else if (front && left) {
      setLeft(false);
      setVisit(reelVisit(newSession()));
    }
  }, [focused, appState, front, left]);
  const inFront = front && !left;
  const [feed, setFeed] = useState<Feed>({ status: "loading", session: null });
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [visible, setVisible] = useState(0);

  useEffect(() => {
    let live = true;
    setGone(new Set());
    setVisible(0);
    readReels(visit.session)
      .catch((error: unknown) => {
        console.warn("reels: not read", error);
        return { status: "failed" } as const;
      })
      .then((read) => {
        if (!live) return;
        setFeed(
          read.status === "ok"
            ? {
                status: "ok",
                session: visit.session,
                items: feedItems(read.value),
              }
            : { status: "failed", session: visit.session },
        );
      })
      .catch((error: unknown) => {
        console.warn("reels: not shown", error);
      });
    return () => {
      live = false;
    };
  }, [visit]);

  const items = useMemo(
    (): FeedPage[] =>
      feed.status === "ok" && feed.session === visit.session
        ? [...feed.items.filter((item) => !gone.has(item.key)), CAUGHT_UP]
        : [],
    [feed, gone, visit],
  );
  // The reels just ahead (and the one just left, for a swipe back) stay loaded.
  const near = useMemo(() => {
    const keys = new Set<string>();
    const left = items[visible - 1];
    if (left !== undefined) keys.add(left.key);
    let ahead = 0;
    for (const item of items.slice(visible + 1)) {
      if (ahead === AHEAD) break;
      keys.add(item.key);
      if (item.kind === "reel") ahead += 1;
    }
    return keys;
  }, [items, visible]);

  const onViewable = useRef(
    ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
      const first = viewableItems.find((v) => v.isViewable)?.index;
      if (first !== undefined) setVisible(first);
    },
  ).current;

  const renderItem = useCallback(
    ({ item, index }: { item: FeedPage; index: number }) => {
      if (item.kind === "caughtUp")
        return (
          <ReelCaughtUp
            visit={visit}
            active={inFront && index === visible}
            width={window.width}
            height={height}
          />
        );
      return item.kind === "reel" ? (
        <ReelPlayer
          reel={item.reel}
          visit={visit}
          visible={index === visible}
          inFront={inFront}
          near={near.has(item.key)}
          look={look}
          width={window.width}
          height={height}
        />
      ) : (
        <ReelQuizCard
          visit={visit}
          slot={item.slot}
          slugs={item.slugs}
          active={inFront && index === visible}
          onNone={() => {
            // Nothing to ask from this window: the card goes, the next reel moves up.
            setGone((was) => new Set(was).add(item.key));
          }}
          width={window.width}
          height={height}
        />
      );
    },
    [inFront, visible, near, visit, look, window.width, height],
  );

  if (feed.session === visit.session && feed.status === "failed")
    return (
      <View style={[styles.centre, { backgroundColor: c.page }]}>
        <Text style={{ color: c.ink }}>{"Couldn't load Reels."}</Text>
      </View>
    );
  if (feed.session !== visit.session || feed.status !== "ok")
    return (
      <View style={{ flex: 1, backgroundColor: c.page }}>
        <ReelSkeleton reducedMotion={reducedMotion} label="Loading reels" />
      </View>
    );
  if (!items.some((item) => item.kind === "reel"))
    return (
      <View style={[styles.centre, { backgroundColor: c.page }]}>
        <Text style={{ color: c["ink-muted"] }}>No reels yet.</Text>
      </View>
    );
  return (
    <FlatList
      // A new visit starts a new list, from the top.
      key={visit.session}
      testID="reels"
      style={{ backgroundColor: c.page }}
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      extraData={renderItem}
      pagingEnabled
      snapToInterval={height}
      snapToAlignment="start"
      decelerationRate="fast"
      showsVerticalScrollIndicator={false}
      getItemLayout={(_, index) => ({
        length: height,
        offset: height * index,
        index,
      })}
      initialNumToRender={1 + AHEAD}
      // Three pages each way: the next two reels stay rendered past a quiz card.
      windowSize={7}
      viewabilityConfig={VIEWABILITY}
      onViewableItemsChanged={onViewable}
      onLayout={(e) => {
        setPage(e.nativeEvent.layout.height);
      }}
    />
  );
}

const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: "center", justifyContent: "center" },
});
