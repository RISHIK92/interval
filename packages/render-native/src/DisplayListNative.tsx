import React from "react";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText, TSpan } from "react-native-svg";
import type { DisplayList, Node } from "@interval/video-core";
import { FONTS } from "@interval/video-core";
import { defaultMeasure, type Measure } from "./tree";
import { pathLength } from "./pathLength";

export type Props = {
  list: DisplayList;
  onChoose?: (id: string, correct: boolean) => void;
  // Static text metrics (core's measure()); falls back to an average-advance estimate.
  measure?: Measure;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function renderNode(n: Node, key: string, measure: Measure, onChoose?: Props["onChoose"]): React.ReactElement {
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
        <Path key={key} d={n.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={p.fill ?? "none"}
          opacity={p.opacity ?? 1} strokeLinecap={p.lineCap ?? "round"} strokeLinejoin="round"
          strokeDasharray={dash} strokeDashoffset={offset} />
      );
    }
    case "circle": {
      const p = n.paint;
      return <Circle key={key} cx={n.cx} cy={n.cy} r={n.r} stroke={p.stroke} strokeWidth={p.strokeWidth}
        fill={p.fill ?? "none"} opacity={p.opacity ?? 1} />;
    }
    case "text": {
      const reveal = clamp01(n.reveal ?? 1);
      const text = (
        <SvgText key={key} x={n.x} y={n.y} fontFamily={FONTS[n.font]} fontSize={n.size} fontWeight={n.weight}
          fill={n.color} textAnchor={n.anchor} opacity={n.opacity ?? 1}
          letterSpacing={n.letterSpacing ? n.letterSpacing * n.size : undefined}
          clipPath={reveal < 1 ? `url(#${key}-clip)` : undefined}>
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
          {n.children.map((c, i) => renderNode(c, `${key}.${i}`, measure, onChoose))}
        </G>
      );
    }
    case "choice":
      return (
        <G key={key} onPress={() => onChoose?.(n.id, n.correct)}>
          <Rect x={n.x} y={n.y} width={n.w} height={n.h} rx={12} fill="transparent" stroke="currentColor" />
          <SvgText x={n.x + n.w / 2} y={n.y + n.h / 2} fontFamily={FONTS.sans} fontSize={Math.min(24, n.h * 0.4)}
            textAnchor="middle" alignmentBaseline="middle">
            <TSpan>{n.label}</TSpan>
          </SvgText>
        </G>
      );
  }
}

export function DisplayListNative({ list, onChoose, measure = defaultMeasure }: Props) {
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${list.width} ${list.height}`}>
      <Rect x={0} y={0} width={list.width} height={list.height} fill={list.background} />
      {list.nodes.map((n, i) => renderNode(n, `n${i}`, measure, onChoose))}
    </Svg>
  );
}
