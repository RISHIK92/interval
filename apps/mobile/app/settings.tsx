import { type } from "@interval/tokens";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { NotifyHere } from "../components/NotifyHere";
import { PushSettings } from "../components/PushSettings";
import { useColors } from "../components/theme";
import { authClient } from "../lib/auth";
import { discardBooks } from "../lib/books";
import { listen } from "../lib/listen";
import { forgetThisPhone } from "../lib/push";

// Owner, 2026-12-03: Settings, split from Profile and opened from its gear: who is
// signed in, this phone's notifications, and Sign out. The other settings are on the
// web's Profile for now.
export default function SettingsScreen() {
  const c = useColors();
  const { data } = authClient.useSession();
  return (
    <ScrollView
      style={{ backgroundColor: c.page }}
      contentContainerStyle={styles.page}
    >
      <View style={[styles.card, { borderColor: c.hairline }]}>
        <Text style={{ color: c["ink-muted"] }}>Signed in as</Text>
        <Text style={[styles.email, { color: c.ink }]}>{data?.user.email}</Text>
      </View>
      {/* P4-W19-S04a, P4-W24-S01: this phone's pushes, and which and when (PushSettings
        brings its own Notifications heading, on a plan with push.notify). */}
      <View style={[styles.card, { borderColor: c.hairline }]}>
        <NotifyHere />
        <PushSettings />
      </View>
      <Text style={{ color: c["ink-muted"] }}>
        Your choices, GitHub, country and university are set in Settings on the
        web for now.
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 16, paddingBottom: 40 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 4 },
  email: { fontSize: type.section.size, fontWeight: type.section.weight },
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
