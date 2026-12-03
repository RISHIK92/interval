import type {
  PreferencesProblem,
  PreferencesResponse,
} from "@interval/api-client";
import { type } from "@interval/tokens";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import {
  readPreferences,
  resetInferred,
  savePreferences,
  showSourceAgain,
} from "../lib/preferences";
import { Cube, familyOf } from "./Cube";
import { Pulse, Retry, SETUP_MESSAGE } from "./LoadState";
import { LEVEL_WORDS } from "./ProfileProgress";
import { useColors, useScheme } from "./theme";

// Owner, 2026-12-03: Profile's Preferences tab, as the web's /profile/preferences: the
// explicit choices (PER-1: they always win over what's inferred), what was inferred
// from feedback with Reset (§5A), and the hidden sources with Show again.

type Level = PreferencesResponse["level"];
type Choices = { goals: string[]; topics: string[]; level: Level };
type Reading =
  | { status: "loading" }
  | { status: "setup" | "failed" }
  | { status: "ok"; preferences: PreferencesResponse };
type Saving =
  | { status: "clean" | "dirty" | "saving" | "saved" | "setup" | "failed" }
  | { status: "missing"; missing: PreferencesProblem["missing"] };

// As the web's form says them.
const MISSING: Record<PreferencesProblem["missing"], string> = {
  goal: "Pick at least one goal.",
  topic: "Pick at least one topic.",
  level: "Pick a level.",
  "topic-unavailable": "That topic isn't available yet.",
};
const LEVELS = ["beginner", "intermediate", "advanced"] as const;

const chosen = (preferences: PreferencesResponse): Choices => ({
  goals: preferences.goals,
  topics: preferences.topics,
  level: preferences.level,
});
const toggled = (list: string[], id: string) =>
  list.includes(id) ? list.filter((one) => one !== id) : [...list, id];

export function ProfilePreferences({ onSaved }: { onSaved: () => void }) {
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  const load = useCallback(() => {
    let current = true;
    void readPreferences()
      .catch((error: unknown) => {
        console.warn("preferences: not read", error);
        return { status: "failed" } as const;
      })
      .then((got) => {
        if (!current) return;
        setReading(
          got.status === "ok"
            ? { status: "ok", preferences: got.value }
            : { status: got.status === "conflict" ? "setup" : "failed" },
        );
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(load, [load]);

  if (reading.status === "loading") return <Skeleton />;
  if (reading.status !== "ok")
    return (
      <Retry
        message={
          reading.status === "setup"
            ? SETUP_MESSAGE
            : "Couldn't load your preferences."
        }
        onRetry={() => {
          setReading({ status: "loading" });
          load();
        }}
      />
    );
  return (
    <Loaded
      preferences={reading.preferences}
      onChanged={(preferences) => {
        setReading({ status: "ok", preferences });
      }}
      onReread={load}
      onSaved={onSaved}
    />
  );
}

function Loaded({
  preferences,
  onChanged,
  onReread,
  onSaved,
}: {
  preferences: PreferencesResponse;
  onChanged: (preferences: PreferencesResponse) => void;
  onReread: () => void;
  onSaved: () => void;
}) {
  const c = useColors();
  const scheme = useScheme();
  const [choices, setChoices] = useState<Choices>(() => chosen(preferences));
  const [saving, setSaving] = useState<Saving>({ status: "clean" });
  const edit = (next: Choices) => {
    setChoices(next);
    setSaving({ status: "dirty" });
  };
  const save = async () => {
    setSaving({ status: "saving" });
    const result = await savePreferences(choices).catch((error: unknown) => {
      console.warn("preferences: not saved", error);
      return { status: "failed" } as const;
    });
    if (result.status === "ok") {
      setChoices(chosen(result.value));
      setSaving({ status: "saved" });
      onChanged(result.value);
      onSaved();
    } else if (result.status === "missing") setSaving(result);
    else
      setSaving({ status: result.status === "conflict" ? "setup" : "failed" });
  };
  const said =
    saving.status === "missing"
      ? { text: MISSING[saving.missing], color: c.wrong, alert: true }
      : saving.status === "setup"
        ? {
            // A 409, as Profile says it: onboarding is still to do.
            text: SETUP_MESSAGE,
            color: c.wrong,
            alert: true,
          }
        : saving.status === "failed"
          ? {
              text: "Couldn't save your choices. Try again.",
              color: c.wrong,
              alert: true,
            }
          : saving.status === "dirty"
            ? {
                text: "You have unsaved changes",
                color: familyOf("system-design").line[scheme],
                alert: false,
              }
            : saving.status === "saved"
              ? {
                  text: "Saved. Your feed updates on the next break.",
                  color: c["go-text"],
                  alert: false,
                }
              : {
                  text: "All changes saved",
                  color: c["ink-muted"],
                  alert: false,
                };

  return (
    <>
      <View
        style={[
          styles.card,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <View style={styles.block}>
          <Heading
            title="What should your breaks add up to?"
            detail="Pick one or more. Your feed mixes them."
            large
          />
          {preferences.goalOptions.map((goal) => {
            const on = choices.goals.includes(goal.id);
            return (
              <Pressable
                key={goal.id}
                accessibilityRole="checkbox"
                accessibilityLabel={goal.title}
                accessibilityHint={goal.detail}
                accessibilityState={{ checked: on }}
                onPress={() => {
                  edit({ ...choices, goals: toggled(choices.goals, goal.id) });
                }}
                style={({ pressed }) => [
                  styles.goal,
                  on
                    ? {
                        borderColor: c.select,
                        borderWidth: 2,
                        backgroundColor: familyOf("distributed-systems").tint[
                          scheme
                        ],
                      }
                    : { borderColor: c.hairline },
                  pressed ? styles.pressed : null,
                ]}
              >
                <View
                  style={[
                    styles.goalIcon,
                    { backgroundColor: familyOf(goal.topic).tint[scheme] },
                  ]}
                >
                  <Cube topic={goal.topic} size={32} />
                </View>
                <View style={styles.grow}>
                  <Text style={[styles.goalTitle, { color: c.ink }]}>
                    {goal.title}
                  </Text>
                  <Text style={[styles.detail, { color: c["ink-muted"] }]}>
                    {goal.detail}
                  </Text>
                </View>
                {on ? <Check /> : null}
              </Pressable>
            );
          })}
        </View>

        <View
          style={[styles.block, styles.divided, { borderTopColor: c.hairline }]}
        >
          <Heading
            title="Topics"
            detail="What your concepts and challenges come from."
          />
          <View style={styles.chips}>
            {preferences.topicOptions.map((topic) => {
              const on = choices.topics.includes(topic.id);
              return (
                <Pressable
                  key={topic.id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={topic.name}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    edit({
                      ...choices,
                      topics: toggled(choices.topics, topic.id),
                    });
                  }}
                  style={({ pressed }) => [
                    styles.topic,
                    on
                      ? {
                          borderColor: c.select,
                          borderWidth: 2,
                          backgroundColor: familyOf("distributed-systems").tint[
                            scheme
                          ],
                        }
                      : { borderColor: c.hairline },
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.topicIcon,
                      { backgroundColor: familyOf(topic.id).tint[scheme] },
                    ]}
                  >
                    <Cube topic={topic.id} size={24} />
                  </View>
                  <Text style={[styles.topicName, { color: c.ink }]}>
                    {topic.name}
                  </Text>
                  {on ? <Check small /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[styles.block, styles.divided, { borderTopColor: c.hairline }]}
        >
          <Heading
            title="Your level"
            detail="Sets how deep explanations and questions go."
          />
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Level"
            style={[styles.segments, { backgroundColor: c.well }]}
          >
            {LEVELS.map((level) => {
              const on = level === choices.level;
              return (
                <Pressable
                  key={level}
                  accessibilityRole="radio"
                  accessibilityLabel={LEVEL_WORDS[level]}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    edit({ ...choices, level });
                  }}
                  style={[
                    styles.segment,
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
                      { color: on ? c.ink : c["ink-soft"] },
                    ]}
                  >
                    {LEVEL_WORDS[level]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[styles.block, styles.divided, { borderTopColor: c.hairline }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save choices"
            accessibilityState={{ busy: saving.status === "saving" }}
            disabled={saving.status === "saving"}
            onPress={() => {
              void save();
            }}
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: c.ink },
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={[styles.primaryText, { color: c.page }]}>
              Save choices
            </Text>
          </Pressable>
          <Text
            accessibilityRole={said.alert ? "alert" : "text"}
            accessibilityLiveRegion="polite"
            style={[styles.detail, { color: said.color }]}
          >
            {said.text}
          </Text>
        </View>
      </View>

      <Inferred
        inferred={preferences.inferred}
        onReset={async () => {
          const done = await resetInferred().catch((error: unknown) => {
            console.warn("preferences: not reset", error);
            return false;
          });
          if (done) onReread();
          return done;
        }}
      />
      <Hidden
        hidden={preferences.hidden}
        onShow={async (sourceId) => {
          const done = await showSourceAgain(sourceId).catch(
            (error: unknown) => {
              console.warn("source: not shown again", error);
              return false;
            },
          );
          if (done)
            onChanged({
              ...preferences,
              hidden: preferences.hidden.filter(
                (source) => source.sourceId !== sourceId,
              ),
            });
          return done;
        }}
      />
    </>
  );
}

function Inferred({
  inferred,
  onReset,
}: {
  inferred: PreferencesResponse["inferred"];
  onReset: () => Promise<boolean>;
}) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const empty =
    inferred.more.length === 0 &&
    inferred.less.length === 0 &&
    inferred.avoided.length === 0;
  const boxes = [
    ["More like these", inferred.more.map((one) => one.title), "Nothing yet"],
    ["Less like these", inferred.less.map((one) => one.title), "Nothing yet"],
    [
      "Not interested",
      inferred.avoided.map((one) => one.name),
      "No topics pushed down",
    ],
  ] as const;
  return (
    <View
      style={[
        styles.card,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      <Heading
        title="Inferred from your feedback"
        detail="These shape your feed alongside your choices. Your choices always win."
      />
      {boxes.map(([title, names, none]) => (
        <View
          key={title}
          accessible
          accessibilityLabel={`${title}: ${names.length === 0 ? none : names.join(", ")}`}
          style={[styles.box, { backgroundColor: c.well }]}
        >
          <Text style={[styles.boxTitle, { color: c.ink }]}>{title}</Text>
          {names.length === 0 ? (
            <Text style={[styles.detail, { color: c["ink-muted"] }]}>
              {none}
            </Text>
          ) : (
            names.map((name) => (
              <Text
                key={name}
                style={[styles.detail, { color: c["ink-soft"] }]}
              >
                {name}
              </Text>
            ))
          )}
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reset inferred interests"
        accessibilityState={{ disabled: empty || busy, busy }}
        disabled={empty || busy}
        onPress={() => {
          setBusy(true);
          setFailed(false);
          void onReset().then((done) => {
            setBusy(false);
            setFailed(!done);
          });
        }}
        style={({ pressed }) => [
          styles.outline,
          { borderColor: empty ? c.hairline : c["hairline-strong"] },
          pressed ? styles.pressed : null,
        ]}
      >
        <Text
          style={[
            styles.outlineText,
            { color: empty ? c["ink-muted"] : c.ink },
          ]}
        >
          Reset inferred interests
        </Text>
      </Pressable>
      {failed ? (
        <Text accessibilityRole="alert" style={{ color: c.wrong }}>
          Couldn't reset them. Try again.
        </Text>
      ) : null}
    </View>
  );
}

function Hidden({
  hidden,
  onShow,
}: {
  hidden: PreferencesResponse["hidden"];
  onShow: (sourceId: string) => Promise<boolean>;
}) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  return (
    <View
      style={[
        styles.card,
        { borderColor: c.hairline, backgroundColor: c.card },
      ]}
    >
      <Heading title="Hidden sources" detail={null} />
      {hidden.length === 0 ? (
        <Text style={[styles.detail, { color: c["ink-muted"] }]}>
          No hidden sources.
        </Text>
      ) : (
        hidden.map((source) => (
          <View
            key={source.sourceId}
            style={[styles.source, { borderTopColor: c.hairline }]}
          >
            <Text style={[styles.grow, styles.sourceName, { color: c.ink }]}>
              {source.name}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Show ${source.name} again`}
              onPress={() => {
                setFailed(false);
                void onShow(source.sourceId).then((done) => {
                  setFailed(!done);
                });
              }}
              style={({ pressed }) => [
                styles.outline,
                { borderColor: c["hairline-strong"] },
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={[styles.outlineText, { color: c.ink }]}>
                Show again
              </Text>
            </Pressable>
          </View>
        ))
      )}
      {failed ? (
        <Text accessibilityRole="alert" style={{ color: c.wrong }}>
          Couldn't show it again. Try again.
        </Text>
      ) : null}
    </View>
  );
}

function Heading({
  title,
  detail,
  large = false,
}: {
  title: string;
  detail: string | null;
  large?: boolean;
}) {
  const c = useColors();
  return (
    <View style={styles.heading}>
      <Text
        accessibilityRole="header"
        style={[large ? styles.titleLarge : styles.title, { color: c.ink }]}
      >
        {title}
      </Text>
      {detail === null ? null : (
        <Text style={[styles.detail, { color: c["ink-muted"] }]}>{detail}</Text>
      )}
    </View>
  );
}

// A chosen goal or topic's tick; the checkbox's state says it to a screen reader.
function Check({ small = false }: { small?: boolean }) {
  const c = useColors();
  const size = small ? 20 : 26;
  return (
    <View
      style={[
        styles.check,
        { width: size, height: size, backgroundColor: c.select },
      ]}
    >
      <Svg
        width={size * 0.6}
        height={size * 0.6}
        viewBox="0 0 24 24"
        fill="none"
        stroke={c.page}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d="m5 12 5 5L20 7" />
      </Svg>
    </View>
  );
}

function Skeleton() {
  const c = useColors();
  const block = { backgroundColor: c.well };
  return (
    <Pulse label="Loading your preferences" testID="preferences-skeleton">
      <View style={[styles.blank, block]} />
      <View style={[styles.blankShort, block]} />
    </Pulse>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  card: { borderWidth: 1, borderRadius: 24, padding: 20, gap: 14 },
  block: { gap: 12 },
  divided: { borderTopWidth: 1, paddingTop: 20 },
  heading: { gap: 4 },
  titleLarge: {
    fontSize: type.title.size,
    fontWeight: type.title.weight,
    letterSpacing: type.title.letterSpacing * type.title.size,
  },
  title: { fontSize: 19, fontWeight: "700" },
  detail: { fontSize: type.body.size, lineHeight: 21 },
  pressed: { opacity: 0.7 },
  goal: {
    borderWidth: 1.5,
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 76,
  },
  goalIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  goalTitle: { fontSize: 17, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  topic: {
    borderWidth: 1.5,
    borderRadius: 999,
    minHeight: 52,
    paddingLeft: 8,
    paddingRight: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  topicIcon: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  topicName: { fontSize: 16, fontWeight: "600" },
  check: { borderRadius: 999, alignItems: "center", justifyContent: "center" },
  segments: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderRadius: 14,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  lifted: { shadowOpacity: 1, shadowRadius: 3, elevation: 1 },
  segmentText: { fontSize: type.body.size, fontWeight: "600" },
  primary: {
    minHeight: 50,
    borderRadius: 999,
    paddingHorizontal: 28,
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  primaryText: { fontSize: 16, fontWeight: "600" },
  outline: {
    borderWidth: 1.5,
    borderRadius: 999,
    minHeight: 44,
    paddingHorizontal: 18,
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  outlineText: { fontSize: type.body.size, fontWeight: "600" },
  box: { borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16, gap: 4 },
  boxTitle: { fontSize: 14, fontWeight: "600" },
  source: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  sourceName: { fontSize: 16, fontWeight: "500" },
  blank: { height: 320, borderRadius: 24 },
  blankShort: { height: 160, borderRadius: 24 },
});
