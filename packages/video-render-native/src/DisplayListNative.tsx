import React from "react";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText, TSpan } from "react-native-svg";
import { FONTS, type DisplayList, type Font, type Node, type Weight } from "@interval/video-core";
import { defaultMeasure, type Families, type Measure } from "./tree";
import { pathLength } from "./pathLength";

export type Props = {
  list: DisplayList;
  onChoose?: (id: string, correct: boolean) => void;
  // Static text metrics; the default is core's measure(), made from the bundled files.
  measure?: Measure;
  // The host's registered font files, one family name per font and weight. Without
  // them text names the display list's families, which a phone doesn't have, so it
  // shows in the system font (as it does while the host is still loading the files).
  families?: Families;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// Unset props left out, not passed as undefined: react-native-svg's prop types don't take
// undefined under exactOptionalPropertyTypes, which the app compiles this with.
function present<T extends Record<string, unknown>>(props: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

// A registered family is one static weight already: asking it for bold as well makes
// Android draw a synthetic bold over the bold file.
function face(font: Font, weight: Weight, families: Families | undefined): { fontFamily: string; fontWeight: Weight } {
  return families === undefined ? { fontFamily: FONTS[font], fontWeight: weight } : { fontFamily: families[font][weight], fontWeight: 400 };
}

type Ctx = { measure: Measure; families: Families | undefined; onChoose: Props["onChoose"] };

function renderNode(n: Node, key: string, ctx: Ctx): React.ReactElement {
  const { measure, onChoose } = ctx;
  switch (n.t) {
    case "path": {
      const p = n.paint;
      const draw = clamp01(n.draw ?? 1);
      let dash: string | undefined = p.dash?.join(" ");
      let offset: number | undefined;
      if (n.draw !== undefined && draw < 1) {
        // Draw-on: one dash as long as the path, shifted back by the hidden fraction.
        const len = pathLength(n.d);
        dash = `${len} ${len}`;
        offset = len * (1 - draw);
      }
      return (
        <Path key={key} d={n.d} {...present({ stroke: p.stroke, strokeWidth: p.strokeWidth, strokeDasharray: dash, strokeDashoffset: offset })}
          fill={p.fill ?? "none"} opacity={p.opacity ?? 1} strokeLinecap={p.lineCap ?? "round"} strokeLinejoin="round" />
      );
    }
    case "circle": {
      const p = n.paint;
      return <Circle key={key} cx={n.cx} cy={n.cy} r={n.r} {...present({ stroke: p.stroke, strokeWidth: p.strokeWidth })}
        fill={p.fill ?? "none"} opacity={p.opacity ?? 1} />;
    }
    case "text": {
      const reveal = clamp01(n.reveal ?? 1);
      const text = (
        <SvgText key={key} x={n.x} y={n.y} {...face(n.font, n.weight, ctx.families)} fontSize={n.size}
          fill={n.color} textAnchor={n.anchor} opacity={n.opacity ?? 1}
          {...present({
            letterSpacing: n.letterSpacing ? n.letterSpacing * n.size : undefined,
            clipPath: reveal < 1 ? `url(#${key}-clip)` : undefined,
          })}>
          <TSpan>{n.text}</TSpan>
        </SvgText>
      );
      if (reveal >= 1) return text;
      const w = measure(n.text, n.font, n.size, n.weight);
      const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
      return (
        <G key={`${key}-g`}>
          <Defs>
            <ClipPath id={`${key}-clip`}>
              <Rect x={x0} y={n.y - n.size * 1.2} width={w * reveal} height={n.size * 1.6} />
            </ClipPath>
          </Defs>
          {text}
        </G>
      );
    }
    case "group": {
      const [tx, ty] = n.translate ?? [0, 0];
      return (
        <G key={key} opacity={n.opacity ?? 1} transform={tx || ty ? `translate(${tx} ${ty})` : undefined}>
          {n.children.map((c, i) => renderNode(c, `${key}.${i}`, ctx))}
        </G>
      );
    }
    case "choice":
      return (
        <Rect key={key} x={n.x} y={n.y} width={n.w} height={n.h} fill="transparent" accessibilityLabel={n.label} onPress={() => onChoose?.(n.id, n.correct)} />
      );
  }
}

export function DisplayListNative({ list, onChoose, measure = defaultMeasure, families }: Props) {
  const ctx: Ctx = { measure, families, onChoose };
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${list.width} ${list.height}`}>
      <Rect x={0} y={0} width={list.width} height={list.height} fill={list.background} />
      {list.nodes.map((n, i) => renderNode(n, `n${i}`, ctx))}
    </Svg>
  );
}
