import type { ProfileResponse } from "@interval/api-client";
import { families, type } from "@interval/tokens";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { readProfile } from "../lib/profile";
import { Pulse, Retry, SETUP_MESSAGE } from "./LoadState";
import { ProfilePreferences } from "./ProfilePreferences";
import { LEVEL_WORDS, ProfileProgress } from "./ProfileProgress";
import { ProfileSettings } from "./ProfileSettings";
import { useColors, useScheme } from "./theme";

// Owner, 2026-12-03: Profile in three tabs, as the web's: Progress, Preferences and
// Settings, under one header. One screen with the tab in its state, so switching
// neither stacks screens nor reads the profile again; /settings opens it on Settings.
export type ProfileTab = "progress" | "preferences" | "settings";
const TABS: readonly (readonly [ProfileTab, string])[] = [
  ["progress", "Progress"],
  ["preferences", "Preferences"],
  ["settings", "Settings"],
];

export type Reading =
  | { status: "loading" }
  | { status: "setup" | "failed" }
  | { status: "ok"; profile: ProfileResponse };

export function ProfileScreen({ initial }: { initial: ProfileTab }) {
  const c = useColors();
  const [tab, setTab] = useState<ProfileTab>(initial);
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  // Read on each visit (follows, GitHub, country change on the web), on Try again, and
  // after a save here changes what the header shows.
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
  const reload = () => {
    load();
  };

  return (
    <ScrollView
      style={{ backgroundColor: c.page }}
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
    >
      {reading.status === "loading" ? (
        <HeaderSkeleton full={tab === "progress"} />
      ) : reading.status === "ok" ? (
        <Header
          profile={reading.profile}
          onEdit={
            tab === "progress"
              ? () => {
                  setTab("preferences");
                }
              : null
          }
        />
      ) : (
        <Retry
          message={
            reading.status === "setup"
              ? SETUP_MESSAGE
              : "Couldn't load your profile."
          }
          onRetry={() => {
            setReading({ status: "loading" });
            load();
          }}
        />
      )}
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
                setTab(key);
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
      {tab === "progress" ? (
        <ProfileProgress
          reading={reading}
          onEdit={() => {
            setTab("preferences");
          }}
          onReread={reload}
        />
      ) : tab === "preferences" ? (
        <ProfilePreferences onSaved={reload} />
      ) : (
        <ProfileSettings
          profile={reading.status === "ok" ? reading.profile : null}
          onSaved={reload}
        />
      )}
    </ScrollView>
  );
}

function Header({
  profile,
  onEdit,
}: {
  profile: ProfileResponse;
  onEdit: (() => void) | null;
}) {
  const c = useColors();
  const scheme = useScheme();
  const shown = profile.firstName ?? profile.username;
  const topics = profile.topicsChosen.length;
  const line = `@${profile.username} · ${LEVEL_WORDS[profile.level]} · ${String(topics)} ${topics === 1 ? "topic" : "topics"}`;
  return (
    <View style={styles.headerBlock}>
      <View style={styles.identity}>
        {/* The web's avatar (ADR-0045 header): the initial on a topic family's tint. */}
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[
            styles.avatar,
            { backgroundColor: families["distributed-systems"].tint[scheme] },
          ]}
        >
          <Text
            style={[
              styles.initial,
              { color: families["distributed-systems"].right[scheme] },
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
            accessibilityLabel={`Username ${profile.username}, ${LEVEL_WORDS[profile.level]}, ${String(topics)} ${topics === 1 ? "topic" : "topics"}`}
            style={[styles.subline, { color: c["ink-muted"] }]}
          >
            {line}
          </Text>
        </View>
      </View>
      {onEdit === null ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit goals and topics"
          onPress={onEdit}
          style={({ pressed }) => [
            styles.outline,
            { borderColor: c["hairline-strong"] },
            pressed ? styles.pressed : null,
          ]}
        >
          <Text style={[styles.outlineText, { color: c.ink }]}>
            Edit goals and topics
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// The header's shape; on Progress, its tiles and cards too.
function HeaderSkeleton({ full }: { full: boolean }) {
  const c = useColors();
  const block = { backgroundColor: c.well };
  return (
    <Pulse label="Loading your profile" testID="profile-skeleton">
      <View style={styles.identity}>
        <View style={[styles.avatar, block]} />
        <View style={[styles.grow, styles.lines]}>
          <View style={[styles.lineWide, block]} />
          <View style={[styles.lineShort, block]} />
        </View>
      </View>
      {full ? (
        <>
          <View style={styles.tiles}>
            {[0, 1, 2].map((key) => (
              <View key={key} style={[styles.tileBlank, block]} />
            ))}
          </View>
          <View style={[styles.cardBlank, block]} />
          <View style={[styles.cardBlank, block]} />
        </>
      ) : null}
    </Pulse>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 20, paddingBottom: 40 },
  grow: { flex: 1 },
  headerBlock: { gap: 14 },
  identity: { flexDirection: "row", alignItems: "center", gap: 16 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: { fontSize: 30, fontWeight: "700" },
  name: {
    fontSize: type.display.size,
    fontWeight: type.display.weight,
    letterSpacing: type.display.letterSpacing * type.display.size,
  },
  subline: { fontSize: type.body.size, marginTop: 4 },
  outline: {
    borderWidth: 1.5,
    borderRadius: 999,
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  outlineText: { fontSize: type.body.size, fontWeight: "600" },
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
  lines: { gap: 8 },
  lineWide: { height: 22, width: "70%", borderRadius: 8 },
  lineShort: { height: 14, width: "40%", borderRadius: 7 },
  tiles: { flexDirection: "row", gap: 8 },
  tileBlank: { flex: 1, height: 84, borderRadius: 20 },
  cardBlank: { height: 140, borderRadius: 24 },
});
