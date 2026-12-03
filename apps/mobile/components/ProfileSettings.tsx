import type { ProfileResponse } from "@interval/api-client";
import { type } from "@interval/tokens";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { authClient } from "../lib/auth";
import { discardBooks } from "../lib/books";
import { listen } from "../lib/listen";
import { saveName } from "../lib/profile";
import { forgetThisPhone } from "../lib/push";
import { NotifyHere } from "./NotifyHere";
import { PushSettings } from "./PushSettings";
import { useColors } from "./theme";

// Owner, 2026-12-03: Profile's Settings tab, as the web's /profile/settings has room for
// on a phone: who is signed in and the display name, this phone's notifications, and
// Sign out. The app has no theme setting (it follows the device), so no Appearance.
export function ProfileSettings({
  profile,
  onSaved,
}: {
  profile: ProfileResponse | null;
  onSaved: () => void;
}) {
  const c = useColors();
  const { data } = authClient.useSession();
  return (
    <>
      <View
        style={[
          styles.card,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: c.ink }]}
        >
          Profile
        </Text>
        <Text style={[styles.detail, { color: c["ink-muted"] }]}>
          How you appear on Play and to friends.
        </Text>
        <View>
          <Text style={{ color: c["ink-muted"] }}>Signed in as</Text>
          <Text style={[styles.email, { color: c.ink }]}>
            {data?.user.email}
          </Text>
        </View>
        {/* The whole saved name to start from (owner, 2026-12-03): the first name alone
          would drop the rest on save. Without a profile, the header above says why and
          offers Try again. */}
        {profile === null ? null : (
          <DisplayName current={profile.displayName ?? ""} onSaved={onSaved} />
        )}
      </View>
      {/* P4-W19-S04a, P4-W24-S01: this phone's pushes, and which and when (PushSettings
        brings its own Notifications heading, on a plan with push.notify). */}
      <View
        style={[
          styles.card,
          { borderColor: c.hairline, backgroundColor: c.card },
        ]}
      >
        <NotifyHere />
        <PushSettings />
      </View>
      <Text style={{ color: c["ink-muted"] }}>
        GitHub, country, university, the agent hook and friends are managed in
        Settings on the web.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          // The session is cleared on the phone first; if the server can't be told,
          // its copy lapses on its own (30 days), so the failure is only logged.
          // P4-W19-S04a: the phone stops getting this account's pushes first.
          // P4-W21-S04 (DB-6): no book file outlives the session.
          // P4-W23-S02: nor does this account's audio.
          listen().reset();
          forgetThisPhone()
            .then(() => discardBooks())
            .then(() => authClient.signOut())
            .catch((error: unknown) => {
              console.warn("sign out: server not told", error);
            });
        }}
        style={({ pressed }) => [
          styles.button,
          { borderColor: c["hairline-strong"] },
          pressed ? styles.pressed : null,
        ]}
      >
        <Text style={{ color: c.wrong, fontWeight: type.section.weight }}>
          Sign out
        </Text>
      </Pressable>
    </>
  );
}

const SAID = {
  saved: "Name saved.",
  // Onboarding's limits, which the server checks (ProfileNameBody).
  name: "Enter a name of 1 to 80 characters.",
  failed: "Couldn't save your name. Try again.",
} as const;

function DisplayName({
  current,
  onSaved,
}: {
  current: string;
  onSaved: () => void;
}) {
  const c = useColors();
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<keyof typeof SAID | null>(null);
  const save = async () => {
    setBusy(true);
    setSaid(null);
    const result = await saveName(name).catch((error: unknown) => {
      console.warn("name: not saved", error);
      return "failed" as const;
    });
    setBusy(false);
    setSaid(result);
    if (result === "saved") onSaved();
  };
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.ink }]}>Display name</Text>
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel="Display name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setSaid(null);
          }}
          autoCapitalize="words"
          autoComplete="given-name"
          returnKeyType="done"
          onSubmitEditing={() => {
            void save();
          }}
          style={[
            styles.input,
            { borderColor: c["hairline-strong"], color: c.ink },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save name"
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={() => {
            void save();
          }}
          style={({ pressed }) => [
            styles.primary,
            { backgroundColor: c.ink },
            pressed ? styles.pressed : null,
          ]}
        >
          <Text style={[styles.primaryText, { color: c.page }]}>Save name</Text>
        </Pressable>
      </View>
      {said === null ? null : (
        <Text
          accessibilityRole={said === "saved" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={{ color: said === "saved" ? c["go-text"] : c.wrong }}
        >
          {SAID[said]}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 24, padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: "700" },
  detail: { fontSize: 14, lineHeight: 20 },
  email: { fontSize: type.section.size, fontWeight: type.section.weight },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: "600" },
  inputRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  primary: {
    minHeight: 48,
    borderRadius: 999,
    paddingHorizontal: 20,
    justifyContent: "center",
  },
  primaryText: { fontSize: type.body.size, fontWeight: "600" },
  button: {
    borderWidth: 1,
    borderRadius: 999,
    padding: 12,
    alignItems: "center",
    alignSelf: "flex-start",
    paddingHorizontal: 20,
  },
  pressed: { opacity: 0.7 },
});
