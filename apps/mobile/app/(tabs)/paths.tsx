import type { BooksResponse, PathsResponse } from "@interval/api-client";
import { type } from "@interval/tokens";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useColors } from "../../components/theme";
import { readBooks } from "../../lib/books";
import { readPaths, setPath } from "../../lib/paths";

type Path = PathsResponse["paths"][number];

// P4-W21-S03 (§5F, Q-P2-27): the live topic paths. ADR-0066, as on the web: Your
// paths (active, then paused, then retired, each with its progress), the finished
// ones apart under Finished, then Explore paths filtered by topic chips; Start adds
// one beside the others, Pause stays the user's.
export default function PathsScreen() {
  const c = useColors();
  const [list, setList] = useState<Path[] | "loading" | "setup" | "failed">(
    "loading",
  );
  const [said, setSaid] = useState<string | null>(null);
  // Explore's topic chip (null: All), as the web's ?topic=.
  const [topic, setTopic] = useState<string | null>(null);
  // P4-W21-S04 (§5F): the user's own PDF books, read here in sessions.
  const [books, setBooks] = useState<BooksResponse["books"]>([]);

  const load = useCallback(() => {
    void readBooks()
      .catch((error: unknown) => {
        console.warn("books: not read", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        if (got.status === "ok") setBooks(got.value.books);
      });
    void readPaths()
      .catch((error: unknown) => {
        console.warn("paths: not read", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        setList(
          got.status === "ok"
            ? got.value.paths
            : got.status === "conflict"
              ? "setup"
              : "failed",
        );
      });
  }, []);
  // Read again on each visit: a path started or paused elsewhere shows.
  useFocusEffect(load);

  const change = (path: Path, action: "start" | "pause") => {
    setSaid(null);
    void setPath(path.pathId, action)
      .catch((error: unknown) => {
        console.warn("paths: not changed", error);
        return false;
      })
      .then((ok) => {
        if (!ok) {
          setSaid("Couldn't change the path. Try again.");
          return;
        }
        if (action === "start") router.push(`/paths/${path.pathId}`);
        else load();
      });
  };

  if (!Array.isArray(list))
    return (
      <View style={[styles.page, { backgroundColor: c.page }]}>
        <Text style={{ color: c.ink }}>
          {list === "loading"
            ? "Loading…"
            : list === "setup"
              ? "Finish setting up on the web (topics and level), then come back."
              : "Couldn't load your paths."}
        </Text>
      </View>
    );
  const yours = list
    .filter((p) => p.mine !== null && !p.finished)
    .sort((a, b) => standing(a) - standing(b));
  const finished = list.filter((p) => p.mine !== null && p.finished);
  const unfollowed = list.filter((p) => p.mine === null);
  const topics = [
    ...new Set(unfollowed.flatMap((p) => (p.topic === null ? [] : [p.topic]))),
  ];
  const on = topic !== null && topics.includes(topic) ? topic : null;
  const explore =
    on === null ? unfollowed : unfollowed.filter((p) => p.topic === on);
  const card = (path: Path) => (
    <View key={path.pathId} style={[styles.card, { borderColor: c.hairline }]}>
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          router.push(`/paths/${path.pathId}`);
        }}
      >
        <Text style={[styles.title, { color: c.ink }]}>{path.name}</Text>
      </Pressable>
      {path.mine === null && !path.retired ? null : (
        <Text style={{ color: c["ink-muted"] }}>
          {path.retired
            ? "Retired"
            : path.mine === "active"
              ? "Active"
              : "Paused"}
        </Text>
      )}
      <Text style={{ color: c.ink }}>{path.why}</Text>
      <Text style={{ color: c["ink-muted"] }}>
        {`${String(path.sections)} sections · ${String(path.readings)} readings · ${String(Math.round(path.minutes))} min`}
      </Text>
      {path.progress === null ? null : (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`${path.name}: ${String(path.progress.completed)} of ${String(path.progress.of)} readings completed`}
          accessibilityValue={{
            min: 0,
            max: path.progress.of,
            now: path.progress.completed,
          }}
          style={[styles.track, { backgroundColor: c.track }]}
        >
          <View
            style={[
              styles.fill,
              {
                backgroundColor: c.go,
                width: `${String(path.progress.of === 0 ? 0 : (path.progress.completed / path.progress.of) * 100)}%`,
              },
            ]}
          />
        </View>
      )}
      {path.retired ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${path.mine === "active" ? "Pause" : path.mine === "paused" ? "Resume" : "Start"} ${path.name}`}
          onPress={() => {
            change(path, path.mine === "active" ? "pause" : "start");
          }}
          style={[styles.pill, { backgroundColor: c.ink }]}
        >
          <Text style={{ color: c.page }}>
            {path.mine === "active"
              ? "Pause"
              : path.mine === "paused"
                ? "Resume"
                : "Start"}
          </Text>
        </Pressable>
      )}
    </View>
  );
  return (
    <ScrollView
      style={{ backgroundColor: c.page }}
      contentContainerStyle={styles.page}
    >
      {said === null ? null : (
        <Text accessibilityLiveRegion="polite" style={{ color: c.ink }}>
          {said}
        </Text>
      )}
      {list.length === 0 ? (
        <Text style={{ color: c["ink-muted"] }}>No paths yet.</Text>
      ) : null}
      {yours.length === 0 ? null : (
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: c.ink }]}
        >
          Your paths
        </Text>
      )}
      {yours.map(card)}
      {finished.length === 0 ? null : (
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: c.ink }]}
        >
          Finished
        </Text>
      )}
      {finished.map((path) => (
        <Pressable
          key={path.pathId}
          accessibilityRole="link"
          onPress={() => {
            router.push(`/paths/${path.pathId}`);
          }}
          style={[styles.finished, { borderColor: c.hairline }]}
        >
          <Text style={{ color: c.ink }}>{`✓ ${path.name}`}</Text>
        </Pressable>
      ))}
      {unfollowed.length === 0 ? null : (
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: c.ink }]}
        >
          Explore paths
        </Text>
      )}
      {topics.length > 1 ? (
        <View style={styles.chips}>
          {[null, ...topics].map((t) => (
            <Pressable
              key={t ?? "all"}
              accessibilityRole="button"
              accessibilityState={{ selected: t === on }}
              onPress={() => {
                setTopic(t);
              }}
              style={[
                styles.chip,
                { borderColor: t === on ? c.ink : c.hairline },
              ]}
            >
              <Text style={{ color: t === on ? c.ink : c["ink-muted"] }}>
                {t === null ? "All" : `#${t}`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {explore.map(card)}
      {books.length === 0 ? null : (
        <Text style={[styles.title, { color: c.ink }]}>Your books</Text>
      )}
      {books.map((book) => (
        <View
          key={book.bookId}
          style={[styles.card, { borderColor: c.hairline }]}
        >
          <Text style={[styles.title, { color: c.ink }]}>{book.title}</Text>
          <Text style={{ color: c["ink-muted"] }}>
            {`${String(book.done)} of ${String(book.of)} sessions done`}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${book.next === null ? "Read again" : book.started ? "Resume" : "Start"} ${book.title}`}
            onPress={() => {
              router.push(
                `/books/${book.bookId}?session=${book.next ?? book.first}`,
              );
            }}
            style={[styles.pill, { backgroundColor: c.ink }]}
          >
            <Text style={{ color: c.page }}>
              {book.next === null
                ? "Read again"
                : book.started
                  ? "Resume"
                  : "Start"}
            </Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

// Your paths' order, as the web's: active, then paused, then retired.
const standing = (p: Path): number =>
  p.retired ? 2 : p.mine === "active" ? 0 : 1;

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  title: { fontSize: type.section.size, fontWeight: type.section.weight },
  track: { height: 8, borderRadius: 999, overflow: "hidden" },
  fill: { height: 8, borderRadius: 999 },
  finished: { borderWidth: 1, borderRadius: 16, padding: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pill: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
});
