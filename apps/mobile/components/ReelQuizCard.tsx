import type { ReelAnswerResult, ReelQuestion } from "@interval/api-client";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { answerReel, readReelQuiz, type ReelVisit } from "../lib/reels";
import { useColors } from "./theme";

// ADR-0064: the quiz card closing a window of reels. Asked for once it's in view and the
// window's view reports have landed (so its last reel counts); with nothing to ask, the
// card goes (onNone) and the next reel takes its place.
type Props = {
  visit: ReelVisit;
  slot: number;
  slugs: string[];
  active: boolean;
  onNone: () => void;
  width: number;
  height: number;
};

type Card =
  | { status: "waiting" }
  | { status: "failed" }
  | { status: "ok"; question: ReelQuestion };

export function ReelQuizCard({
  visit,
  slot,
  slugs,
  active,
  onNone,
  width,
  height,
}: Props) {
  const c = useColors();
  const [card, setCard] = useState<Card>({ status: "waiting" });
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<ReelAnswerResult | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // Answered before (409) or gone (404): the options stay, closed.
  const [closed, setClosed] = useState(false);
  const asked = useRef(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  // The latest onNone, without asking again when the parent's changes.
  const none = useRef(onNone);
  none.current = onNone;

  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    void visit
      .flush()
      .then(() => readReelQuiz({ session: visit.session, slot, slugs }))
      .catch((error: unknown) => {
        console.warn("reel quiz: not read", error);
        return { status: "failed" } as const;
      })
      .then((read) => {
        if (!mounted.current) return;
        if (read.status !== "ok") setCard({ status: "failed" });
        else if (read.value.question === null) none.current();
        else setCard({ status: "ok", question: read.value.question });
      });
  }, [active, visit, slot, slugs]);

  const answer = (question: ReelQuestion, i: number) => {
    setChosen(i);
    setSaid(null);
    void answerReel({
      session: visit.session,
      slot,
      key: question.key,
      chosen: i,
    })
      .catch((error: unknown) => {
        console.warn("reel answer: not sent", error);
        return { status: "failed" } as const;
      })
      .then((sent) => {
        if (!mounted.current) return;
        if (sent.status === "conflict") {
          // Already answered (another try of this card): nothing to say.
          setClosed(true);
          return;
        }
        if (sent.status === "none") {
          setClosed(true);
          setSaid("This question isn't available any more. Swipe on.");
          return;
        }
        if (sent.status !== "ok") {
          setChosen(null);
          setSaid("Couldn't send your answer. Try again.");
          return;
        }
        setResult(sent.value);
      });
  };

  return (
    <View style={[styles.page, { width, height, backgroundColor: c.page }]}>
      {card.status === "waiting" ? (
        <Text style={{ color: c["ink-muted"] }}>Quiz</Text>
      ) : card.status === "failed" ? (
        <Text style={{ color: c.ink }}>Couldn't load the quiz. Swipe on.</Text>
      ) : (
        <>
          <Text
            style={[
              styles.tag,
              { backgroundColor: c.well, color: c["ink-muted"] },
            ]}
          >
            AI-drafted
          </Text>
          <Text style={{ color: c["ink-muted"] }}>
            {card.question.conceptName}
          </Text>
          <Text style={[styles.stem, { color: c.ink }]}>
            {card.question.stem}
          </Text>
          {/* AI-3: the source line the AI-drafted question rests on. */}
          {card.question.citation === "" ? null : (
            <Text style={{ color: c["ink-muted"] }}>
              {`From the video: “${card.question.citation}”`}
            </Text>
          )}
          {card.question.options.map((option, i) => {
            const mark =
              result === null
                ? ""
                : i === result.correctOption
                  ? " ✓"
                  : i === chosen
                    ? " ✗"
                    : "";
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={option}
                accessibilityState={{
                  disabled: chosen !== null || closed,
                  selected: i === chosen,
                }}
                disabled={chosen !== null || closed}
                onPress={() => {
                  answer(card.question, i);
                }}
                style={[
                  styles.option,
                  {
                    borderColor:
                      result !== null && i === result.correctOption
                        ? c.ink
                        : c.hairline,
                  },
                ]}
              >
                <Text style={{ color: c.ink }}>{`${option}${mark}`}</Text>
              </Pressable>
            );
          })}
          {said === null ? null : (
            <Text accessibilityLiveRegion="polite" style={{ color: c.ink }}>
              {said}
            </Text>
          )}
          {result === null ? null : (
            <View accessibilityLiveRegion="polite" style={styles.reveal}>
              <Text style={[styles.verdict, { color: c.ink }]}>
                {result.correct ? "Right" : "Wrong"}
              </Text>
              <Text style={{ color: c.ink }}>{result.explain}</Text>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 12, justifyContent: "center" },
  tag: {
    alignSelf: "flex-start",
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
  },
  stem: { fontSize: 20, fontWeight: "600" },
  option: { borderWidth: 1, borderRadius: 12, padding: 14, minHeight: 44 },
  reveal: { gap: 6 },
  verdict: { fontSize: 18, fontWeight: "600" },
});
