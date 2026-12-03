import type { ProfileResponse } from "@interval/api-client";
import { families, type } from "@interval/tokens";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useColors, useScheme } from "../components/theme";
import { useReducedMotion } from "../components/useReducedMotion";
import { readProfile } from "../lib/profile";

// Owner, 2026-12-03: Profile, split from Settings. Who the player is, what they've
// learned, their goals and follows; the settings sit behind the gear. Choosing goals,
// GitHub, country and university stay on the web for now.

type Concept = ProfileResponse["topics"][number]["concepts"][number];
type Reading =
  | { status: "loading" }
  | { status: "setup" | "failed" }
  | { status: "ok"; profile: ProfileResponse };

// §3.1's learner states in words, as the web's (never colour alone).
const STATE_WORDS: Record<Concept["state"], string> = {
  explored: "Explored",
  practiced: "Practiced",
  mastered: "Mastered",
  due_for_review: "Due for review",
};

const STATS = [
  ["mastered", "Mastered"],
  ["practiced", "Practiced"],
  ["explored", "Explored"],
  ["due", "Due"],
] as const;

// A topic drawn in its family's colour; one the tokens don't know yet, in go.
const hasFamily = (topic: string): topic is keyof typeof families =>
  Object.hasOwn(families, topic);

export default function ProfileScreen() {
  const c = useColors();
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  // Read on each visit (goals, country and follows change on the web), and on Try again.
  const load = useCallback(() => {
    let current = true;
    void readProfile()
      .catch((error: unknown) => {
        console.warn("profile: not read", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        if (!current) return;
        if (got.status === "ok")
          setReading({ status: "ok", profile: got.value });
        else
          setReading({
            status: got.status === "conflict" ? "setup" : "failed",
          });
      });
    return () => {
      current = false;
    };
  }, []);
  useFocusEffect(load);

  return (
    <ScrollView
      style={{ backgroundColor: c.page }}
      contentContainerStyle={styles.page}
    >
      <View style={styles.topBar}>
        <SettingsButton />
      </View>
      {reading.status === "loading" ? (
        <Skeleton />
      ) : reading.status === "ok" ? (
        <Loaded profile={reading.profile} />
      ) : (
        <View style={[styles.card, { borderColor: c.hairline }]}>
          <Text accessibilityRole="alert" style={{ color: c.ink }}>
            {reading.status === "setup"
              ? "Finish setting up on the web (topics, level and username), then come back."
              : "Couldn't load your profile."}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            onPress={() => {
              setReading({ status: "loading" });
              load();
            }}
            style={({ pressed }) => [
              styles.pill,
              { borderColor: c["hairline-strong"] },
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={{ color: c.ink, fontWeight: type.section.weight }}>
              Try again
            </Text>
          </Pressable>
        </View>
      )}
      {/* ADR-0064: Library's tab went to Reels; on the phone it opens from here, whether
        or not the profile could be read. */}
      <Link href="/library" asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Library"
          // One object, not an array: Link's asChild passes it through a Slot.
          style={{
            ...styles.card,
            ...styles.libraryRow,
            borderColor: c.hairline,
          }}
        >
          <View style={styles.grow}>
            <Text style={[styles.rowTitle, { color: c.ink }]}>Library</Text>
            <Text style={{ color: c["ink-muted"] }}>Audio queue</Text>
          </View>
          <Text style={[styles.chevron, { color: c["ink-muted"] }]}>›</Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
}

function SettingsButton() {
  const c = useColors();
  return (
    <Link href="/settings" asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Settings"
        hitSlop={8}
        style={{ ...styles.gear, backgroundColor: c.well }}
      >
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Circle
            cx={12}
            cy={12}
            r={6.5}
            stroke={c.ink}
            strokeWidth={1.8}
            fill="none"
          />
          <Circle
            cx={12}
            cy={12}
            r={2.5}
            stroke={c.ink}
            strokeWidth={1.8}
            fill="none"
          />
          <Path
            d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"
            stroke={c.ink}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </Svg>
      </Pressable>
    </Link>
  );
}

function Loaded({ profile }: { profile: ProfileResponse }) {
  const c = useColors();
  const scheme = useScheme();
  const shown = profile.firstName ?? profile.username;
  const chips = [
    profile.league === null
      ? null
      : { key: "league", text: `${profile.league} league`, label: null },
    profile.country === null
      ? null
      : {
          key: "country",
          text: profile.country.name,
          label: `Country: ${profile.country.name}`,
        },
    profile.university === null
      ? null
      : {
          key: "university",
          text: profile.university.name,
          label: `University: ${profile.university.name}`,
        },
  ].filter((chip) => chip !== null);
  return (
    <>
      <View style={styles.identity}>
        {/* The web's avatar (ADR-0045 header): the initial on a topic family's tint. */}
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[
            styles.avatar,
            {
              backgroundColor: families["distributed-systems"].tint[scheme],
            },
          ]}
        >
          <Text
            style={[
              styles.initial,
              { color: families["distributed-systems"].line[scheme] },
            ]}
          >
            {shown.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={styles.grow}>
          <Text
            accessibilityRole="header"
            style={[styles.name, { color: c.ink }]}
          >
            {shown}
          </Text>
          <Text
            accessibilityLabel={`Username ${profile.username}`}
            style={{ color: c["ink-muted"], fontSize: type.body.size }}
          >
            @{profile.username}
          </Text>
        </View>
      </View>
      {chips.length === 0 ? null : (
        <View style={styles.chips}>
          {chips.map((chip) => (
            <View
              key={chip.key}
              accessible
              accessibilityLabel={chip.label ?? chip.text}
              style={[styles.chip, { backgroundColor: c.well }]}
            >
              <Text style={[styles.chipText, { color: c["ink-soft"] }]}>
                {chip.text}
              </Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.stats}>
        {STATS.map(([key, word]) => (
          <View
            key={key}
            accessible
            accessibilityLabel={`${String(profile.stats[key])} ${key === "due" ? "due for review" : word.toLowerCase()}`}
            style={[styles.stat, { backgroundColor: c.well }]}
          >
            <Text style={[styles.statNumber, { color: c.ink }]}>
              {profile.stats[key]}
            </Text>
            <Text style={[styles.statWord, { color: c["ink-muted"] }]}>
              {word}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.follows}>
        <Text
          accessibilityLabel={`${String(profile.followers)} ${profile.followers === 1 ? "follower" : "followers"}`}
          style={{ color: c.ink }}
        >
          <Text style={styles.bold}>{profile.followers}</Text>
          {profile.followers === 1 ? " follower" : " followers"}
        </Text>
        <Text
          accessibilityLabel={`${String(profile.following)} following`}
          style={{ color: c.ink }}
        >
          <Text style={styles.bold}>{profile.following}</Text> following
        </Text>
      </View>

      <View style={[styles.card, { borderColor: c.hairline }]}>
        <Text
          accessibilityRole="header"
          style={[styles.section, { color: c.ink }]}
        >
          Your goals
        </Text>
        {profile.goals.length === 0 ? (
          <Text style={{ color: c["ink-muted"] }}>
            No goals yet. Choose them in Settings on the web.
          </Text>
        ) : (
          profile.goals.map((goal) => (
            <Text
              key={goal.id}
              style={[styles.goal, { backgroundColor: c.well, color: c.ink }]}
            >
              {goal.text}
            </Text>
          ))
        )}
      </View>

      <View style={[styles.card, { borderColor: c.hairline }]}>
        <Text
          accessibilityRole="header"
          style={[styles.section, { color: c.ink }]}
        >
          Your concepts
        </Text>
        {profile.topics.length === 0 ? (
          <Text style={{ color: c["ink-muted"] }}>
            Complete an article, or take Test 60s, to start: the concepts it
            covers show up here.
          </Text>
        ) : (
          profile.topics.map((topic) => {
            const fill = hasFamily(topic.topic)
              ? families[topic.topic].line[scheme]
              : c.go;
            return (
              <View key={topic.topic} style={styles.topic}>
                <View style={styles.topicHead}>
                  <Text
                    accessibilityRole="header"
                    style={[styles.rowTitle, styles.grow, { color: c.ink }]}
                  >
                    {topic.name}
                  </Text>
                  <Text style={{ color: c["ink-muted"] }}>
                    {`${String(topic.mastered)} of ${String(topic.total)} mastered`}
                  </Text>
                </View>
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel={`${topic.name}: ${String(topic.mastered)} of ${String(topic.total)} mastered`}
                  accessibilityValue={{
                    min: 0,
                    max: topic.total,
                    now: topic.mastered,
                  }}
                  style={[styles.track, { backgroundColor: c.track }]}
                >
                  <View
                    style={[
                      styles.fill,
                      {
                        backgroundColor: fill,
                        width: `${String(topic.total === 0 ? 0 : (topic.mastered / topic.total) * 100)}%`,
                      },
                    ]}
                  />
                </View>
                {topic.concepts.map((concept) => (
                  <ConceptRow key={concept.slug} concept={concept} />
                ))}
              </View>
            );
          })
        )}
      </View>
    </>
  );
}

function ConceptRow({ concept }: { concept: Concept }) {
  const c = useColors();
  const dot: Record<Concept["state"], string> = {
    explored: c["hairline-strong"],
    practiced: c.select,
    mastered: c.go,
    due_for_review: c.live,
  };
  const words = `${STATE_WORDS[concept.state]}${concept.due && concept.state !== "due_for_review" ? " · Due for review" : ""}`;
  return (
    <View
      accessible
      accessibilityLabel={`${concept.name}: ${words}`}
      style={[styles.concept, { borderTopColor: c.hairline }]}
    >
      <View style={[styles.dot, { backgroundColor: dot[concept.state] }]} />
      <Text style={[styles.grow, { color: c.ink }]}>{concept.name}</Text>
      <Text
        style={{
          color: concept.state === "mastered" ? c["go-text"] : c["ink-muted"],
        }}
      >
        {words}
      </Text>
    </View>
  );
}

// While the profile is read: its shape in grey, pulsing unless Reduce Motion is on.
function Skeleton() {
  const c = useColors();
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.5,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [reduced, pulse]);
  const block = { backgroundColor: c.well };
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your profile"
      accessibilityState={{ busy: true }}
      testID="profile-skeleton"
      style={[styles.skeleton, { opacity: pulse }]}
    >
      <View style={styles.identity}>
        <View style={[styles.avatar, block]} />
        <View style={[styles.grow, styles.lines]}>
          <View style={[styles.lineWide, block]} />
          <View style={[styles.lineShort, block]} />
        </View>
      </View>
      <View style={styles.stats}>
        {STATS.map(([key]) => (
          <View key={key} style={[styles.stat, styles.statBlank, block]} />
        ))}
      </View>
      <View style={[styles.cardBlank, block]} />
      <View style={[styles.cardBlank, block]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 16, paddingBottom: 40 },
  topBar: { flexDirection: "row", justifyContent: "flex-end" },
  gear: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  grow: { flex: 1 },
  identity: { flexDirection: "row", alignItems: "center", gap: 16 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: { fontSize: type.display.size, fontWeight: "700" },
  name: {
    fontSize: type.display.size,
    fontWeight: type.display.weight,
    letterSpacing: type.display.letterSpacing * type.display.size,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: "600" },
  stats: { flexDirection: "row", gap: 8 },
  stat: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: "center",
    gap: 2,
  },
  statNumber: { fontSize: type.title.size, fontWeight: type.title.weight },
  statWord: { fontSize: 12, fontWeight: "600" },
  follows: { flexDirection: "row", gap: 20 },
  bold: { fontWeight: "700" },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  section: { fontSize: type.section.size, fontWeight: type.section.weight },
  goal: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: "hidden",
    fontSize: type.body.size,
  },
  topic: { gap: 6, marginTop: 4 },
  topicHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  track: { height: 8, borderRadius: 999, overflow: "hidden" },
  fill: { height: 8, borderRadius: 999 },
  concept: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 999 },
  rowTitle: { fontWeight: type.section.weight },
  libraryRow: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  chevron: { fontSize: 24 },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignSelf: "flex-start",
  },
  pressed: { opacity: 0.7 },
  skeleton: { gap: 16 },
  lines: { gap: 8 },
  lineWide: { height: 22, width: "70%", borderRadius: 8 },
  lineShort: { height: 14, width: "40%", borderRadius: 7 },
  statBlank: { height: 64 },
  cardBlank: { height: 120, borderRadius: 16 },
});
