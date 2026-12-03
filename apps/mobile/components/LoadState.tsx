import { type } from "@interval/tokens";
import { type ReactNode, useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useColors } from "./theme";
import { useReducedMotion } from "./useReducedMotion";

// Profile's tabs while they read (owner, 2026-12-03): their shape in grey, pulsing
// unless Reduce Motion is on.
export function Pulse({
  label,
  testID,
  children,
}: {
  label: string;
  testID: string;
  children: ReactNode;
}) {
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
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      testID={testID}
      style={[styles.pulse, { opacity: pulse }]}
    >
      {children}
    </Animated.View>
  );
}

// A 409 from Profile's routes: onboarding or the username is still to do, on the web.
export const SETUP_MESSAGE =
  "Finish setting up on the web (topics, level and username), then come back.";

// A read that failed or can't be done yet: why, and Try again.
export function Retry({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const c = useColors();
  return (
    <View style={[styles.card, { borderColor: c.hairline }]}>
      <Text accessibilityRole="alert" style={{ color: c.ink }}>
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Try again"
        onPress={onRetry}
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
  );
}

const styles = StyleSheet.create({
  pulse: { gap: 16 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 10 },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    alignSelf: "flex-start",
  },
  pressed: { opacity: 0.7 },
});
