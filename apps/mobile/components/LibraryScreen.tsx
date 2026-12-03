import { families, type } from "@interval/tokens";
import { useFocusEffect, useRouter } from "expo-router";
import {
  LIBRARY_LIMIT,
  type LibraryResponse,
  type LibraryTab,
} from "@interval/api-client";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { sendControl } from "../lib/feed";
import { readLibrary } from "../lib/library";
import { listen } from "../lib/listen";
import { startQuiz } from "../lib/quiz";
import { Cube } from "./Cube";
import { Pulse, Retry, SETUP_MESSAGE } from "./LoadState";
import { clock, MiniPlayer, useListen } from "./MiniPlayer";
import { useColors, useScheme } from "./theme";

// Owner, 2026-12-03: Library as the web's /library: the counts, what's due as a
// banner, then Saved, Notes, Audio and History, one at a time, under Profile's segmented
// control. The tab and its search live in this screen's state, so switching neither
// stacks screens nor drops the counts.
type Tab = LibraryTab | "audio";
const TABS: readonly (readonly [Tab, string])[] = [
  ["saved", "Saved"],
  ["notes", "Notes"],
  ["audio", "Audio"],
  ["history", "History"],
];
export const isTab = (value: string): value is Tab =>
  TABS.some(([key]) => key === value);

// Typing settles before the server is asked again.
const SEARCH_DEBOUNCE_MS = 300;
// The route reads no more of a search than this.
const SEARCH_MAX = 200;

type Item = LibraryResponse["items"][number];
type Summary = Pick<LibraryResponse, "counts" | "reviewMinutes">;
type Rows =
  | { status: "loading" }
  | { status: "setup" | "failed" }
  | { status: "ok"; tab: LibraryTab; q: string; items: Item[] };

// What each tab's search box matches, as the web's (owner, 2026-12-03).
const SEARCHES: Record<LibraryTab, string> = {
  saved: "Search titles and sources",
  notes: "Search notes and titles",
  history: "Search titles and sources",
};

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

// The server counts the newest LIBRARY_LIMIT of each that the Library lists, so the
// limit means "that many or more", as the web shows it.
const counted = (count: number, one: string, many: string) =>
  count >= LIBRARY_LIMIT
    ? `${String(LIBRARY_LIMIT)}+ ${many}`
    : plural(count, one, many);

// ADR-0058: the two states an article shows once opened; an unread one shows none.
const STATE_WORDS = {
  unread: null,
  continue_reading: "Continue reading",
  completed: "Completed",
} as const;

// A row's line for a screen reader, with its state in words, as the web's labels.
const spoken = (meta: string, state: keyof typeof STATE_WORDS) => {
  const word = STATE_WORDS[state];
  return word === null ? meta : `${meta}. ${word}`;
};

const day = (iso: string) => {
  const at = new Date(iso);
  return at.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(at.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: "numeric" }),
  });
};

export function LibraryScreen({ initial }: { initial: Tab }) {
  const c = useColors();
  const audio = useListen();
  const [tab, setTab] = useState<Tab>(initial);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rows, setRows] = useState<Rows>({ status: "loading" });
  // Only the latest read counts: an earlier search, or a Try again before a tab switch,
  // can answer after it.
  const sequence = useRef(0);

  useEffect(() => {
    const settled = setTimeout(() => {
      setQ(text.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(settled);
    };
  }, [text]);

  // Audio lists nothing from here (its queue is the player's), but a read for it still
  // brings the counts and what's due: on a visit, and after a review.
  const read = useCallback(() => {
    sequence.current += 1;
    const asked = sequence.current;
    const listed = tab === "audio" ? null : tab;
    void readLibrary(listed ?? "saved", listed === null ? "" : q)
      .catch((error: unknown) => {
        console.warn("library: not read", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        if (asked !== sequence.current) return;
        if (got.status === "ok") {
          const { counts, reviewMinutes, items } = got.value;
          setSummary({ counts, reviewMinutes });
          if (listed !== null) setRows({ status: "ok", tab: listed, q, items });
        } else if (listed !== null)
          setRows({ status: got.status === "conflict" ? "setup" : "failed" });
      });
    if (tab === "audio") void listen().load();
  }, [tab, q]);

  // Each visit reads again (a save, a note or an open in the reader); a tab or a search
  // reads its rows, and Audio only its queue, keeping the counts already read.
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  }, [read]);
  useFocusEffect(
    useCallback(() => {
      latest.current();
    }, []),
  );
  const visited = useRef(false);
  useEffect(() => {
    if (!visited.current) {
      visited.current = true;
      return;
    }
    if (tab === "audio") void listen().load();
    else read();
  }, [read, tab]);
  useEffect(
    () => () => {
      sequence.current += 1;
    },
    [],
  );

  const choose = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setText("");
    setQ("");
    setRows((was) => (was.status === "ok" ? was : { status: "loading" }));
  };

  const counts = summary?.counts ?? null;
  // The queue the player holds is the freshest audio count once it has been read.
  const audioCount =
    audio.status === "ready" ? audio.queue.length : (counts?.audio ?? 0);

  return (
    <View style={[styles.screen, { backgroundColor: c.page }]}>
      <ScrollView
        style={{ backgroundColor: c.page }}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
      >
        {/* The stack's header names the screen; under it, the counts. */}
        {counts === null ? null : (
          <Text
            accessibilityLabel={`${counted(counts.saved, "saved", "saved")}, ${counted(counts.notes, "note", "notes")}, ${String(audioCount)} audio`}
            style={[styles.counts, { color: c["ink-muted"] }]}
          >
            {`${counted(counts.saved, "saved", "saved")} · ${counted(counts.notes, "note", "notes")} · ${String(audioCount)} audio`}
          </Text>
        )}

        {summary !== null && summary.counts.due > 0 ? (
          <ReviewBanner
            due={summary.counts.due}
            minutes={summary.reviewMinutes}
            onReread={read}
          />
        ) : null}

        <View
          accessibilityRole="tablist"
          style={[styles.segments, { backgroundColor: c.well }]}
        >
          {TABS.map(([key, word]) => {
            const on = key === tab;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityLabel={word}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  choose(key);
                }}
                style={[
                  styles.segment,
                  // The design's lifted segment: a soft shadow in light, none in dark.
                  on
                    ? {
                        ...styles.lifted,
                        backgroundColor: c.lift,
                        shadowColor: c.shadow,
                      }
                    : null,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    on
                      ? { color: c.ink, fontWeight: "600" }
                      : { color: c["ink-soft"] },
                  ]}
                >
                  {word}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === "audio" ? (
          <AudioQueue />
        ) : (
          <>
            <TextInput
              accessibilityLabel={`Search ${TABS.find(([key]) => key === tab)?.[1].toLowerCase() ?? ""}`}
              placeholder={SEARCHES[tab]}
              placeholderTextColor={c["ink-muted"]}
              value={text}
              onChangeText={setText}
              returnKeyType="search"
              maxLength={SEARCH_MAX}
              clearButtonMode="while-editing"
              autoCorrect={false}
              style={[styles.search, { color: c.ink, backgroundColor: c.well }]}
            />
            {rows.status === "setup" || rows.status === "failed" ? (
              <Retry
                message={
                  rows.status === "setup"
                    ? SETUP_MESSAGE
                    : "Couldn't load your library."
                }
                onRetry={() => {
                  setRows({ status: "loading" });
                  read();
                }}
              />
            ) : rows.status === "ok" && rows.tab === tab ? (
              <List
                tab={tab}
                q={rows.q}
                items={rows.items}
                onUnsaved={(itemId) => {
                  setRows((was) =>
                    was.status === "ok"
                      ? {
                          ...was,
                          items: was.items.filter(
                            (item) =>
                              item.kind !== "saved" || item.itemId !== itemId,
                          ),
                        }
                      : was,
                  );
                  // A count at the limit was of the newest only: still that many or more.
                  setSummary((was) =>
                    was === null || was.counts.saved >= LIBRARY_LIMIT
                      ? was
                      : {
                          ...was,
                          counts: {
                            ...was.counts,
                            saved: Math.max(0, was.counts.saved - 1),
                          },
                        },
                  );
                }}
              />
            ) : (
              <RowsSkeleton />
            )}
          </>
        )}
      </ScrollView>
      {/* ADR-0064: Library opens over the tabs, so it carries the mini-player that sits
      on them (§4.1): what its Play starts stays in reach. */}
      <MiniPlayer />
    </View>
  );
}

// What's due, and Start review: the web's review session, opened as the app opens any
// attempt. A 404 means it was all reviewed meanwhile: the library is read again, so the
// banner goes.
function ReviewBanner({
  due,
  minutes,
  onReread,
}: {
  due: number;
  minutes: number | null;
  onReread: () => void;
}) {
  const c = useColors();
  const scheme = useScheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const concepts = plural(due, "concept", "concepts");
  const start = () => {
    setBusy(true);
    setSaid(null);
    void startQuiz({ review: true })
      .catch((error: unknown) => {
        console.warn("review: not started", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        setBusy(false);
        if (got.status === "ok") {
          router.push(`/quiz/${got.value.attemptId}`);
          return;
        }
        if (got.status === "none") {
          setSaid("Nothing is due right now");
          onReread();
        } else setSaid("Couldn't start the review. Try again.");
      });
  };
  return (
    <View
      style={[styles.banner, { backgroundColor: families.review.tint[scheme] }]}
    >
      <View style={styles.bannerTop}>
        <Cube topic="review" size={44} />
        <Text
          accessibilityRole="header"
          accessibilityLabel={`${concepts} due${minutes === null ? "" : `, about ${plural(minutes, "minute", "minutes")}`}`}
          style={[styles.bannerTitle, { color: c.ink }]}
        >
          <Text style={{ color: families.review.right[scheme] }}>◆ </Text>
          {`${concepts} due${minutes === null ? "" : ` · about ${String(minutes)} min`}`}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start review"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={start}
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: c.ink },
          pressed ? styles.pressed : null,
        ]}
      >
        <Svg width={14} height={14} viewBox="0 0 24 24">
          <Path d="M7 4.5v15l12-7.5z" fill={c.page} />
        </Svg>
        <Text style={[styles.primaryText, { color: c.page }]}>
          Start review
        </Text>
      </Pressable>
      {said === null ? null : (
        <Text accessibilityRole="alert" style={{ color: c.ink }}>
          {said}
        </Text>
      )}
    </View>
  );
}

const EMPTY: Record<LibraryTab, { title: string; line: string; cube: string }> =
  {
    saved: {
      title: "Nothing saved yet",
      line: "Save an article from Home or the reader and it waits here.",
      cube: "distributed-systems",
    },
    notes: {
      title: "No notes yet",
      line: "Add a note in the reader; it stays with its article.",
      cube: "databases",
    },
    history: {
      title: "Nothing read yet",
      line: "The articles you open show up here, newest first.",
      cube: "system-design",
    },
  };

function List({
  tab,
  q,
  items,
  onUnsaved,
}: {
  tab: LibraryTab;
  q: string;
  items: Item[];
  onUnsaved: (itemId: string) => void;
}) {
  const c = useColors();
  if (items.length === 0) {
    const empty = EMPTY[tab];
    return q === "" ? (
      <Empty cube={empty.cube} title={empty.title} line={empty.line} />
    ) : (
      <Empty
        cube={empty.cube}
        title="No matches"
        line={`Nothing here matches “${q}”.`}
      />
    );
  }
  return (
    <View
      style={[
        styles.card,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      {items.map((item, at) => {
        const last = at === items.length - 1;
        return item.kind === "saved" ? (
          <SavedRow
            key={item.itemId}
            item={item}
            last={last}
            onUnsaved={onUnsaved}
          />
        ) : item.kind === "note" ? (
          <NoteRow key={item.noteId} item={item} last={last} />
        ) : (
          <HistoryRow key={item.itemId} item={item} last={last} />
        );
      })}
    </View>
  );
}

// ADR-0058: an article opens in the reader, over the publisher's own page. P1-W6-S03:
// one whose page the weekly check found gone has no link to follow, but its row stays.
function Article({
  itemId,
  title,
  linkBroken,
  hint,
  style,
  children,
}: {
  itemId: string;
  title: string;
  linkBroken: boolean;
  hint: string;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const c = useColors();
  const router = useRouter();
  const body = (
    <>
      <Text style={[styles.title, { color: c.ink }]}>{title}</Text>
      {children}
    </>
  );
  if (linkBroken)
    return (
      <View
        accessible
        accessibilityLabel={`${title}. Link broken. ${hint}`}
        style={style}
      >
        {body}
        <View style={[styles.chip, { backgroundColor: c.well }]}>
          <Text style={[styles.chipText, { color: c["ink-soft"] }]}>
            Link broken
          </Text>
        </View>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open article: ${title}`}
      accessibilityHint={hint}
      onPress={() => {
        router.push(`/read/${itemId}`);
      }}
      style={({ pressed }) => [style, pressed ? styles.pressed : null]}
    >
      {body}
    </Pressable>
  );
}

function SavedRow({
  item,
  last,
  onUnsaved,
}: {
  item: Extract<Item, { kind: "saved" }>;
  last: boolean;
  onUnsaved: (itemId: string) => void;
}) {
  const c = useColors();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const meta = [
    item.sourceName,
    item.minutes === null ? null : `${String(item.minutes)} min`,
  ]
    .filter((part) => part !== null)
    .join(" · ");
  const unsaveIt = () => {
    setBusy(true);
    setFailed(false);
    void sendControl(item.itemId, "unsave")
      .catch((error: unknown) => {
        console.warn("library: not unsaved", error);
        return false;
      })
      .then((done) => {
        if (done) onUnsaved(item.itemId);
        else {
          setBusy(false);
          setFailed(true);
        }
      });
  };
  return (
    <View style={[styles.row, last ? null : divider(c.hairline)]}>
      <View style={styles.rowMain}>
        <Article
          itemId={item.itemId}
          title={item.title}
          linkBroken={item.linkBroken}
          hint={spoken(meta, item.state)}
          style={styles.grow}
        >
          <Text style={[styles.meta, { color: c["ink-muted"] }]}>{meta}</Text>
          <StateChip state={item.state} />
        </Article>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Unsave ${item.title}`}
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={unsaveIt}
          style={({ pressed }) => [
            styles.outline,
            { borderColor: c["hairline-strong"] },
            pressed ? styles.pressed : null,
          ]}
        >
          <Text style={[styles.outlineText, { color: c.ink }]}>Unsave</Text>
        </Pressable>
      </View>
      {failed ? (
        <Text accessibilityRole="alert" style={{ color: c.ink }}>
          Couldn't unsave it. Try again.
        </Text>
      ) : null}
    </View>
  );
}

function NoteRow({
  item,
  last,
}: {
  item: Extract<Item, { kind: "note" }>;
  last: boolean;
}) {
  const c = useColors();
  const meta = `${item.sourceName} · Edited ${day(item.updatedAt)}`;
  return (
    <Article
      itemId={item.itemId}
      title={item.title}
      linkBroken={item.linkBroken}
      hint={`Your note: ${item.note}. ${meta}`}
      style={[styles.row, last ? null : divider(c.hairline)]}
    >
      <View style={[styles.quote, { borderLeftColor: c["hairline-strong"] }]}>
        <Text numberOfLines={4} style={[styles.body, { color: c["ink-soft"] }]}>
          {item.note}
        </Text>
      </View>
      <Text style={[styles.meta, { color: c["ink-muted"] }]}>{meta}</Text>
    </Article>
  );
}

function HistoryRow({
  item,
  last,
}: {
  item: Extract<Item, { kind: "history" }>;
  last: boolean;
}) {
  const c = useColors();
  const meta = `${item.sourceName} · Opened ${day(item.openedAt)}`;
  return (
    <Article
      itemId={item.itemId}
      title={item.title}
      linkBroken={item.linkBroken}
      hint={spoken(meta, item.state)}
      style={[styles.row, last ? null : divider(c.hairline)]}
    >
      <Text style={[styles.meta, { color: c["ink-muted"] }]}>{meta}</Text>
      <StateChip state={item.state} />
    </Article>
  );
}

// In words, never colour alone; Completed in the go colours, as the web's.
function StateChip({ state }: { state: keyof typeof STATE_WORDS }) {
  const c = useColors();
  const word = STATE_WORDS[state];
  if (word === null) return null;
  const done = state === "completed";
  return (
    <View
      style={[styles.chip, { backgroundColor: done ? c["go-soft"] : c.well }]}
    >
      <Text
        style={[
          styles.chipText,
          { color: done ? c["go-text"] : c["ink-soft"] },
        ]}
      >
        {word}
      </Text>
    </View>
  );
}

function Empty({
  cube,
  title,
  line,
}: {
  cube: string;
  title: string;
  line: string;
}) {
  const c = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${line}`}
      style={[
        styles.card,
        styles.empty,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      <Cube topic={cube} size={56} />
      <Text style={[styles.emptyTitle, { color: c.ink }]}>{title}</Text>
      <Text style={[styles.body, styles.centered, { color: c["ink-muted"] }]}>
        {line}
      </Text>
    </View>
  );
}

function RowsSkeleton() {
  const c = useColors();
  const block = { backgroundColor: c.well };
  return (
    <Pulse label="Loading your library" testID="library-skeleton">
      {[0, 1, 2].map((key) => (
        <View key={key} style={styles.lines}>
          <View style={[styles.lineWide, block]} />
          <View style={[styles.lineShort, block]} />
        </View>
      ))}
    </Pulse>
  );
}

// P4-W23-S02 (§5I): the audio queue, shared with the web, from the app's one player.
function AudioQueue() {
  const c = useColors();
  const state = useListen();
  if (state.status === "failed")
    return (
      <Retry
        message="Couldn't load your audio queue."
        onRetry={() => void listen().load()}
      />
    );
  if (state.queue.length === 0)
    return (
      <Empty
        cube="review"
        title="Nothing queued"
        line="Listen in the reader adds an article’s AI explainers here."
      />
    );
  return (
    <View
      style={[
        styles.card,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      {state.queue.map((q, at) => (
        <View
          key={q.explainerId}
          style={[
            styles.row,
            styles.rowMain,
            at === state.queue.length - 1 ? null : divider(c.hairline),
          ]}
        >
          <View style={styles.grow}>
            <Text style={[styles.title, { color: c.ink }]}>{q.concept}</Text>
            <Text style={[styles.meta, { color: c["ink-muted"] }]}>
              AI explainer · {clock(q.durationSeconds)}
              {q.positionSeconds > 0 ? ` · at ${clock(q.positionSeconds)}` : ""}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Play ${q.concept}`}
            onPress={() => void listen().play(q.explainerId)}
            style={({ pressed }) => [
              styles.outline,
              { backgroundColor: c.ink, borderColor: c.ink },
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={[styles.outlineText, { color: c.page }]}>Play</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${q.concept}`}
            onPress={() => void listen().remove(q.explainerId)}
            style={({ pressed }) => [
              styles.outline,
              { borderColor: c["hairline-strong"] },
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={[styles.outlineText, { color: c.ink }]}>Remove</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const divider = (color: string) => ({
  borderBottomWidth: 1,
  borderBottomColor: color,
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { padding: 20, gap: 20, paddingBottom: 40 },
  grow: { flex: 1, gap: 4 },
  counts: { fontSize: type.body.size },
  pressed: { opacity: 0.7 },
  segments: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 14 },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  lifted: {
    shadowOpacity: 1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { fontSize: type.body.size },
  search: {
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  banner: { borderRadius: 24, padding: 20, gap: 16 },
  bannerTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  bannerTitle: {
    flex: 1,
    fontSize: 19,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  primary: {
    minHeight: 50,
    borderRadius: 999,
    paddingHorizontal: 26,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
  },
  primaryText: { fontSize: 16, fontWeight: "600" },
  card: { borderWidth: 1, borderRadius: 24, paddingHorizontal: 20 },
  row: { paddingVertical: 16, gap: 6, minHeight: 44 },
  rowMain: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontSize: 16, fontWeight: type.section.weight, lineHeight: 22 },
  meta: { fontSize: 13 },
  body: { fontSize: type.body.size, lineHeight: 21 },
  quote: { borderLeftWidth: 3, paddingLeft: 12 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: "flex-start",
    marginTop: 2,
  },
  chipText: { fontSize: 13, fontWeight: "600" },
  outline: {
    borderWidth: 1.5,
    borderRadius: 999,
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  outlineText: { fontSize: type.body.size, fontWeight: "600" },
  empty: { alignItems: "center", paddingVertical: 32, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: "700" },
  centered: { textAlign: "center" },
  lines: { gap: 8, paddingVertical: 8 },
  lineWide: { height: 18, width: "80%", borderRadius: 8 },
  lineShort: { height: 12, width: "45%", borderRadius: 6 },
});
