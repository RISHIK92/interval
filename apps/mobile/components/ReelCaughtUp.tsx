import type { ReelRelatedArticle } from "@interval/api-client";
import { type } from "@interval/tokens";
import { Link, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { notStarted, startQuiz } from "../lib/quiz";
import { readRelated, type ReelVisit } from "../lib/reels";
import { useColors } from "./theme";

// Owner, 2026-12-02: the feed's last card. Caught up for this visit, three ways on: a
// sprint (its picker starts with the concepts explored, which watching a reel marks), a
// live fastest-finger match, and articles on what was watched. Read once it's in view
// and the visit's view reports have landed, so the last reels count.
type Props = {
  visit: ReelVisit;
  active: boolean;
  width: number;
  height: number;
};

type Reading = "waiting" | "none" | ReelRelatedArticle[];

export function ReelCaughtUp({ visit, active, width, height }: Props) {
  const c = useColors();
  const [reading, setReading] = useState<Reading>("waiting");
  const [starting, setStarting] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const asked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    // Set here too: StrictMode runs this cleanup, then the effect, on mount.
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    void visit
      .flush()
      .then(() => readRelated(visit.session))
      .catch((error: unknown) => {
        console.warn("reels related: not read", error);
        return { status: "failed" } as const;
      })
      .then((read) => {
        if (!mounted.current) return;
        // A failure is logged where it's read; the card goes on without the reading.
        setReading(
          read.status === "ok" && read.value.articles.length > 0
            ? read.value.articles
            : "none",
        );
      });
  }, [active, visit]);

  // As Play starts a sprint.
  const sprint = () => {
    setSaid(null);
    setStarting(true);
    void startQuiz({ game: "sprint" })
      .catch((error: unknown) => {
        console.warn("reels sprint: not started", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        if (!mounted.current) return;
        setStarting(false);
        if (got.status === "ok") router.push(`/quiz/${got.value.attemptId}`);
        else setSaid(notStarted("sprint", got.status));
      });
  };

  return (
    <View style={[styles.page, { width, height, backgroundColor: c.page }]}>
      <View style={styles.head}>
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[styles.badge, { backgroundColor: c.well }]}
        >
          <Text style={[styles.badgeMark, { color: c["go-text"] }]}>✓</Text>
        </View>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: c.ink }]}
        >
          {"You're caught up"}
        </Text>
        <Text style={[styles.body, { color: c["ink-muted"] }]}>
          {"That's every reel for now. Keep it going:"}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Test your knowledge. A quick sprint, starting with concepts you've explored"
          accessibilityState={{ disabled: starting, busy: starting }}
          disabled={starting}
          onPress={sprint}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: c.ink, borderColor: c.ink },
            pressed || starting ? styles.pressed : null,
          ]}
        >
          <View style={styles.actionText}>
            <Text style={[styles.actionTitle, { color: c.page }]}>
              Test your knowledge
            </Text>
            <Text style={[styles.actionAbout, { color: c.page }]}>
              A quick sprint, starting with concepts you've explored
            </Text>
          </View>
          <Text style={[styles.chevron, { color: c.page }]}>›</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Battle others. A live fastest-finger match"
          onPress={() => {
            router.push("/live/fastest_finger");
          }}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: c.card, borderColor: c["hairline-strong"] },
            pressed ? styles.pressed : null,
          ]}
        >
          <View style={styles.actionText}>
            <Text style={[styles.actionTitle, { color: c.ink }]}>
              Battle others
            </Text>
            <Text style={[styles.actionAbout, { color: c["ink-muted"] }]}>
              A live fastest-finger match: first right answer takes the round
            </Text>
          </View>
          <Text style={[styles.chevron, { color: c["ink-muted"] }]}>›</Text>
        </Pressable>
        {said === null ? null : (
          <Text accessibilityLiveRegion="polite" style={{ color: c.ink }}>
            {said}
          </Text>
        )}
      </View>

      {reading === "none" ? null : reading === "waiting" ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading related reading"
          accessibilityState={{ busy: true }}
          style={[styles.article, { borderColor: c.hairline }]}
        >
          <View style={[styles.lineTitle, { backgroundColor: c.well }]} />
          <View style={[styles.lineMeta, { backgroundColor: c.well }]} />
        </View>
      ) : (
        <View style={styles.reading}>
          <Text
            accessibilityRole="header"
            style={[styles.label, { color: c["ink-muted"] }]}
          >
            Read related articles
          </Text>
          {reading.map((article) => {
            const meta =
              article.minutes === null
                ? article.sourceName
                : `${article.sourceName} · ${String(article.minutes)} min`;
            return (
              // ADR-0058: the reader, which opens the publisher's page, as Home's cards.
              <Link
                key={article.itemId}
                href={`/read/${article.itemId}`}
                asChild
              >
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`${article.title}. ${meta}`}
                  style={({ pressed }) => [
                    styles.article,
                    { borderColor: c.hairline },
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text
                    numberOfLines={2}
                    style={[styles.articleTitle, { color: c.ink }]}
                  >
                    {article.title}
                  </Text>
                  <Text numberOfLines={1} style={{ color: c["ink-muted"] }}>
                    {meta}
                  </Text>
                </Pressable>
              </Link>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 24, justifyContent: "center" },
  head: { gap: 8 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  badgeMark: { fontSize: 20, fontWeight: "700" },
  heading: {
    fontSize: type.display.size,
    fontWeight: type.display.weight,
    letterSpacing: type.display.letterSpacing * type.display.size,
  },
  body: { fontSize: type.body.size },
  actions: { gap: 10 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 64,
  },
  actionText: { flex: 1, gap: 2 },
  actionTitle: { fontSize: type.section.size, fontWeight: type.section.weight },
  actionAbout: { opacity: 0.8 },
  chevron: { fontSize: 24 },
  pressed: { opacity: 0.7 },
  reading: { gap: 8 },
  label: { fontSize: 13, fontWeight: "600", letterSpacing: 0.4 },
  article: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  articleTitle: { fontWeight: "600" },
  lineTitle: { height: 16, width: "75%", borderRadius: 8 },
  lineMeta: { height: 12, width: "40%", borderRadius: 6 },
});
