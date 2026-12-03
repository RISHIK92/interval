import { families } from "@interval/tokens";
import Svg, { Path } from "react-native-svg";
import { useScheme } from "./theme";

type Family = (typeof families)[keyof typeof families];

const hasFamily = (topic: string): topic is keyof typeof families =>
  Object.hasOwn(families, topic);

// A topic's family; one the tokens don't know yet borrows review's, as backend does.
export const familyOf = (topic: string): Family =>
  hasFamily(topic) ? families[topic] : families.review;

// The design's topic cube (owner, 2026-12-03): three faces in the family's colours.
// Decoration only; the words beside it say what it is.
export function Cube({ topic, size }: { topic: string; size: number }) {
  const scheme = useScheme();
  const f = familyOf(topic);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path d="M20 6 32 12 20 18 8 12z" fill={f.top[scheme]} />
      <Path d="M8 12 20 18v14L8 26z" fill={f.left[scheme]} />
      <Path d="M20 18 32 12v14L20 32z" fill={f.right[scheme]} />
    </Svg>
  );
}
