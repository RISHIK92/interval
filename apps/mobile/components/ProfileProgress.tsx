import type { ProfileResponse } from "@interval/api-client";
import { families, type } from "@interval/tokens";
import { Link, useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { startQuiz } from "../lib/quiz";
import { Cube, familyOf } from "./Cube";
import type { Reading } from "./ProfileScreen";
import { useColors, useScheme } from "./theme";

// Owner, 2026-12-03: Profile's Progress tab, as the web's /profile: the tiles, what's
// due, the concepts by topic, then goals, GitHub and friends. Choosing goals and topics
// is the Preferences tab; GitHub and friends are managed on the web.

type Topic = ProfileResponse["topics"][number];
type Concept = Topic["concepts"][number];
type Show = "all" | "due";

// §3.1's learner states in words, as the web's (never colour alone).
const STATE_WORDS: Record<Concept["state"], string> = {
  explored: "Explored",
  practiced: "Practiced",
  mastered: "Mastered",
  due_for_review: "Due for review",
};
export const LEVEL_WORDS: Record<ProfileResponse["level"], string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};
// As the web counts it: a due card (P2-W9-S04), or a concept whose state is due.
const isDue = (concept: Concept) =>
  concept.due || concept.state === "due_for_review";

// "A", "A and B", "A, B and C".
const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

export function ProfileProgress({
  reading,
  onEdit,
  onReread,
}: {
  reading: Reading;
  onEdit: () => void;
  onReread: () => void;
}) {
  const c = useColors();
  return (
    <>
      {reading.status === "ok" ? (
        <Loaded profile={reading.profile} onEdit={onEdit} onReread={onReread} />
      ) : null}
      {/* ADR-0064: Library's tab went to Reels; on the phone it opens from here, whether
        or not the profile could be read. */}
      <Link href="/library" asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Library"
          // One object, not an array: Link's asChild passes it through a Slot.
          style={{
            ...styles.card,
            ...styles.row,
            borderColor: c.hairline,
            backgroundColor: c.card,
          }}
        >
          <View style={styles.grow}>
            <Text style={[styles.rowTitle, { color: c.ink }]}>Library</Text>
            <Text style={{ color: c["ink-muted"] }}>
              Saved, notes, audio and history
            </Text>
          </View>
          <Text style={[styles.chevron, { color: c["ink-muted"] }]}>›</Text>
        </Pressable>
      </Link>
    </>
  );
}

function Loaded({
  profile,
  onEdit,
  onReread,
}: {
  profile: ProfileResponse;
  onEdit: () => void;
  onReread: () => void;
}) {
  const c = useColors();
  const scheme = useScheme();
  const review = families.review;
  const explored = profile.topics.reduce((sum, topic) => sum + topic.total, 0);
  const due = profile.stats.due;
  const dueTopics = profile.topics
    .filter((topic) => topic.concepts.some(isDue))
    .map((topic) => topic.name);
  const tiles = [
    [explored, "Concepts explored", "concepts explored", c.ink],
    [due, "Due for review", "due for review", review.right[scheme]],
    [profile.stats.practiced, "Practiced", "practiced", c.ink],
  ] as const;
  return (
    <>
      {profile.league === null ? null : (
        <View
          accessible
          accessibilityLabel={`${profile.league} league`}
          style={[styles.chip, styles.alone, { backgroundColor: c.well }]}
        >
          <Text style={[styles.chipText, { color: c["ink-soft"] }]}>
            {profile.league} league
          </Text>
        </View>
      )}

      <View style={styles.tiles}>
        {tiles.map(([count, word, said, color]) => (
          <View
            key={word}
            accessible
            accessibilityLabel={`${String(count)} ${said}`}
            style={[
              styles.tile,
              { borderColor: c.hairline, backgroundColor: c.card },
            ]}
          >
            <Text style={[styles.tileNumber, { color }]}>{count}</Text>
            <Text style={[styles.tileWord, { color: c["ink-muted"] }]}>
              {word}
            </Text>
          </View>
        ))}
      </View>

      {due === 0 ? null : (
        <DueBanner due={due} topics={dueTopics} onReread={onReread} />
      )}

      <Concepts topics={profile.topics} />

      <View
        style={[
          styles.card,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <View style={styles.cardHead}>
          <Text
            accessibilityRole="header"
            style={[styles.cardTitle, styles.grow, { color: c.ink }]}
          >
            Your goals
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit goals"
            hitSlop={8}
            onPress={onEdit}
            style={({ pressed }) => [
              styles.textButton,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={[styles.link, { color: c.select }]}>Edit</Text>
          </Pressable>
        </View>
        {profile.goals.length === 0 ? (
          <Text style={{ color: c["ink-muted"] }}>No goals yet.</Text>
        ) : (
          profile.goals.map((goal) => (
            <View key={goal.id} style={styles.goal}>
              <View
                style={[
                  styles.goalIcon,
                  { backgroundColor: familyOf(goal.topic).tint[scheme] },
                ]}
              >
                <Cube topic={goal.topic} size={28} />
              </View>
              <Text style={[styles.goalText, { color: c.ink }]}>
                {goal.text}
              </Text>
            </View>
          ))
        )}
        <View style={[styles.divided, { borderTopColor: c.hairline }]}>
          <Text style={[styles.small, { color: c["ink-muted"] }]}>Topics</Text>
          <View style={styles.chips}>
            {profile.topicsChosen.map(({ id, name }) => {
              const f = familyOf(id);
              return (
                <View
                  key={id}
                  style={[styles.chip, { backgroundColor: f.tint[scheme] }]}
                >
                  <Text style={[styles.chipText, { color: f.line[scheme] }]}>
                    {name}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text style={[styles.body, { color: c["ink-soft"] }]}>
            Level ·{" "}
            <Text style={[styles.strong, { color: c.ink }]}>
              {LEVEL_WORDS[profile.level]}
            </Text>
          </Text>
        </View>
      </View>

      <View
        accessible
        accessibilityLabel={
          profile.github === null
            ? "GitHub not connected. Connect it in Settings on the web."
            : `GitHub connected as ${profile.github.login}, ${String(profile.github.repositories)} ${profile.github.repositories === 1 ? "repository" : "repositories"}`
        }
        style={[
          styles.card,
          styles.row,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <Badge topic="databases">
          <Circle cx={6} cy={5} r={2} />
          <Circle cx={6} cy={19} r={2} />
          <Circle cx={18} cy={7} r={2} />
          <Path d="M6 7v10M18 9a6 6 0 0 1-6 6H6" />
        </Badge>
        <View style={styles.grow}>
          <Text style={[styles.rowTitle, { color: c.ink }]}>
            {profile.github === null ? "GitHub" : "GitHub connected"}
          </Text>
          <Text style={[styles.small, { color: c["ink-muted"] }]}>
            {profile.github === null
              ? "Connect it in Settings on the web"
              : `@${profile.github.login} · ${String(profile.github.repositories)} ${profile.github.repositories === 1 ? "repository" : "repositories"}`}
          </Text>
        </View>
      </View>

      <View
        accessible
        accessibilityLabel={`${String(profile.following)} following, ${String(profile.followers)} ${profile.followers === 1 ? "follower" : "followers"}. Follow people by username in Settings on the web.`}
        style={[
          styles.card,
          styles.row,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <Badge topic="distributed-systems">
          <Circle cx={9} cy={8} r={3.5} />
          <Path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14a6 6 0 0 1 3 6" />
        </Badge>
        <View style={styles.grow}>
          <Text style={[styles.rowTitle, { color: c.ink }]}>
            {`${String(profile.following)} following · ${String(profile.followers)} ${profile.followers === 1 ? "follower" : "followers"}`}
          </Text>
          <Text style={[styles.small, { color: c["ink-muted"] }]}>
            Follow people by username on the web
          </Text>
        </View>
      </View>
    </>
  );
}

// What's due, and Start review: the web's review session (oldest first), opened as the
// app opens any attempt. A 404 means it was all reviewed meanwhile: the profile is read
// again, so the counts catch up.
function DueBanner({
  due,
  topics,
  onReread,
}: {
  due: number;
  topics: string[];
  onReread: () => void;
}) {
  const c = useColors();
  const scheme = useScheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const title =
    due === 1
      ? "1 concept is due for review"
      : `${String(due)} concepts are due for review`;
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
        <Cube topic="review" size={52} />
        <View style={styles.grow}>
          <Text
            accessibilityRole="header"
            style={[styles.bannerTitle, { color: c.ink }]}
          >
            {title}
          </Text>
          <Text style={[styles.body, { color: c["ink-soft"] }]}>
            Across {listed(topics)}. Oldest first.
          </Text>
        </View>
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

// An icon on its family's tint, as the design's cards lead with. Decoration only.
function Badge({ topic, children }: { topic: string; children: ReactNode }) {
  const scheme = useScheme();
  const f = familyOf(topic);
  return (
    <View style={[styles.badge, { backgroundColor: f.tint[scheme] }]}>
      <Svg
        width={22}
        height={22}
        viewBox="0 0 24 24"
        fill="none"
        stroke={f.right[scheme]}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </Svg>
    </View>
  );
}

function Concepts({ topics }: { topics: Topic[] }) {
  const c = useColors();
  const scheme = useScheme();
  const [show, setShow] = useState<Show>("all");
  const total = topics.reduce((sum, topic) => sum + topic.concepts.length, 0);
  const due = topics.reduce(
    (sum, topic) => sum + topic.concepts.filter(isDue).length,
    0,
  );
  const groups = topics
    .map((topic) => ({
      topic,
      due: topic.concepts.filter(isDue).length,
      shown: topic.concepts.filter(
        (concept) => show === "all" || isDue(concept),
      ),
    }))
    .filter((group) => group.shown.length > 0);
  const filters = [
    ["all", "All", total],
    ["due", "Due", due],
  ] as const;
  return (
    <View
      style={[
        styles.card,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      <View style={styles.cardHead}>
        <Text
          accessibilityRole="header"
          style={[styles.cardTitle, styles.grow, { color: c.ink }]}
        >
          Your concepts
        </Text>
        {topics.length === 0 ? null : (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Show"
            style={[styles.filters, { backgroundColor: c.well }]}
          >
            {filters.map(([key, word, count]) => {
              const on = key === show;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityLabel={`${word}, ${String(count)}`}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    setShow(key);
                  }}
                  style={[
                    styles.filter,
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
                      styles.filterText,
                      { color: on ? c.ink : c["ink-soft"] },
                    ]}
                  >
                    {word}{" "}
                    <Text style={{ color: c["ink-muted"], fontWeight: "500" }}>
                      {count}
                    </Text>
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      {topics.length === 0 ? (
        <Text style={{ color: c["ink-muted"] }}>
          Complete an article, or take Test 60s, to start: the concepts it
          covers show up here.
        </Text>
      ) : groups.length === 0 ? (
        <Text style={{ color: c["ink-muted"] }}>
          Nothing is due for review.
        </Text>
      ) : (
        groups.map(({ topic, due: topicDue, shown }) => (
          <View key={topic.topic} style={styles.group}>
            <View style={styles.groupHead}>
              <View
                style={[
                  styles.groupIcon,
                  { backgroundColor: familyOf(topic.topic).tint[scheme] },
                ]}
              >
                <Cube topic={topic.topic} size={28} />
              </View>
              <Text
                accessibilityRole="header"
                style={[styles.rowTitle, styles.grow, { color: c.ink }]}
              >
                {topic.name}
              </Text>
              <Text style={[styles.small, { color: c["ink-muted"] }]}>
                {topicDue === 0
                  ? "Nothing due"
                  : `${String(topicDue)} of ${String(topic.concepts.length)} due`}
              </Text>
            </View>
            <View style={[styles.rows, { borderTopColor: c.hairline }]}>
              {shown.map((concept) => (
                <ConceptRow key={concept.slug} concept={concept} />
              ))}
            </View>
          </View>
        ))
      )}
    </View>
  );
}

// Owner, 2026-12-03: a plain row, not a link: the name, Due when due, and its stage.
function ConceptRow({ concept }: { concept: Concept }) {
  const c = useColors();
  const scheme = useScheme();
  const due = isDue(concept);
  // A concept whose state is due has no other stage to show.
  const stage =
    concept.state === "due_for_review" ? null : STATE_WORDS[concept.state];
  const words = [stage, due ? "Due for review" : null]
    .filter((word) => word !== null)
    .join(" · ");
  return (
    <View
      accessible
      accessibilityLabel={`${concept.name}: ${words}`}
      style={[styles.concept, { borderBottomColor: c.hairline }]}
    >
      <Text style={[styles.conceptName, { color: c.ink }]}>{concept.name}</Text>
      {due ? (
        <View
          style={[
            styles.chip,
            { backgroundColor: families.review.tint[scheme] },
          ]}
        >
          <Text
            style={[styles.chipText, { color: families.review.line[scheme] }]}
          >
            Due
          </Text>
        </View>
      ) : null}
      {stage === null ? null : (
        <View
          style={[
            styles.chip,
            {
              backgroundColor:
                concept.state === "mastered" ? c["go-soft"] : c.well,
            },
          ]}
        >
          <Text
            style={[
              styles.chipText,
              {
                color:
                  concept.state === "mastered" ? c["go-text"] : c["ink-soft"],
              },
            ]}
          >
            {stage}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  card: { borderWidth: 1, borderRadius: 24, padding: 20, gap: 14 },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  cardTitle: { fontSize: type.title.size, fontWeight: type.title.weight },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 44 },
  rowTitle: { fontSize: 16, fontWeight: type.section.weight },
  chevron: { fontSize: 24 },
  body: { fontSize: type.body.size, lineHeight: 21 },
  small: { fontSize: 13 },
  strong: { fontWeight: "600" },
  link: { fontSize: type.body.size, fontWeight: "600" },
  textButton: { minHeight: 44, justifyContent: "center" },
  pressed: { opacity: 0.7 },
  alone: { alignSelf: "flex-start" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 13, fontWeight: "600" },
  tiles: { flexDirection: "row", gap: 8 },
  tile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 2,
  },
  tileNumber: { fontSize: 28, fontWeight: "700", letterSpacing: -0.5 },
  tileWord: { fontSize: 13 },
  banner: { borderRadius: 24, padding: 20, gap: 16 },
  bannerTop: { flexDirection: "row", alignItems: "center", gap: 16 },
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
  bannerTitle: {
    fontSize: 19,
    fontWeight: "700",
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  goal: { flexDirection: "row", alignItems: "center", gap: 12 },
  goalIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  goalText: { flex: 1, fontSize: 16, fontWeight: "600" },
  divided: { borderTopWidth: 1, paddingTop: 14, gap: 10 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  filters: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 14 },
  filter: {
    minHeight: 40,
    minWidth: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: "center",
  },
  lifted: { shadowOpacity: 1, shadowRadius: 3, elevation: 1 },
  filterText: { fontSize: 14, fontWeight: "600" },
  group: { gap: 10, paddingTop: 4 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  groupIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rows: { borderTopWidth: 1 },
  concept: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 52,
    borderBottomWidth: 1,
    paddingHorizontal: 4,
  },
  conceptName: { flex: 1, fontSize: 16, fontWeight: "500" },
});
