import { useId } from "react";
import type { ReactElement } from "react";
import { FONTS } from "@interval/video-core";
import type { DisplayList, Node, Paint } from "@interval/video-core";

export type DisplayListSvgProps = {
  list: DisplayList;
  // Live players pass this to make `choice` nodes tappable; MP4 omits it.
  onChoose?: (id: string, correct: boolean) => void;
  // When set, a <style> with @font-face is embedded (see fontFaceCss).
  fontCss?: string;
};

const FALLBACK = { sans: "sans-serif", mono: "monospace", hand: "cursive" } as const;
const family = (f: keyof typeof FONTS) => `${FONTS[f]}, ${FALLBACK[f]}`;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function paintProps(p: Paint) {
  return {
    stroke: p.stroke ?? "none",
    strokeWidth: p.strokeWidth,
    fill: p.fill ?? "none",
    opacity: p.opacity,
    strokeDasharray: p.dash && p.dash.length ? p.dash.join(" ") : undefined,
    strokeLinecap: p.lineCap,
    strokeLinejoin: p.lineCap === "round" ? ("round" as const) : undefined,
  };
}

// Rough text width for the reveal wipe; the clip only needs to cover the glyphs.
function textBox(n: Extract<Node, { t: "text" }>) {
  const w = n.text.length * n.size * (n.font === "mono" ? 0.62 : 0.6) * 1.15 + n.text.length * n.size * (n.letterSpacing ?? 0);
  const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
  return { x0: x0 - n.size * 0.3, w: w + n.size * 0.6, y0: n.y - n.size * 1.2, h: n.size * 1.8 };
}

// Readable label colour for the list background (choice nodes carry no colour).
function inkFor(bg: string): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return "#0f172a";
  const h = m[1]!.length === 3 ? m[1]!.replace(/./g, "$&$&") : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (0.299 * r! + 0.587 * g! + 0.114 * b!) / 255 < 0.5 ? "#f8fafc" : "#0f172a";
}

function Item({ n, id, bg, onChoose }: { n: Node; id: string; bg: string; onChoose?: DisplayListSvgProps["onChoose"] }): ReactElement | null {
  switch (n.t) {
    case "path": {
      const p = paintProps(n.paint);
      if (n.draw === undefined) return <path d={n.d} {...p} />;
      const draw = clamp01(n.draw);
      if (draw <= 0) return null;
      // pathLength=1 normalises the length, so the dash is a pure fraction.
      // A user dash pattern can't coexist with the draw dash; draw wins while drawing.
      const done = draw >= 1;
      return (
        <path
          d={n.d}
          pathLength={1}
          {...p}
          strokeDasharray={done ? p.strokeDasharray : `${draw} 2`}
          strokeDashoffset={done ? undefined : 0}
        />
      );
    }
    case "circle":
      return <circle cx={n.cx} cy={n.cy} r={n.r} {...paintProps(n.paint)} />;
    case "text": {
      const reveal = n.reveal === undefined ? 1 : clamp01(n.reveal);
      if (reveal <= 0) return null;
      const el = (
        <text
          x={n.x}
          y={n.y}
          fontFamily={family(n.font)}
          fontSize={n.size}
          fontWeight={n.weight}
          fill={n.color}
          textAnchor={n.anchor}
          opacity={n.opacity}
          letterSpacing={n.letterSpacing ? `${n.letterSpacing}em` : undefined}
          clipPath={reveal < 1 ? `url(#${id})` : undefined}
        >
          {n.text}
        </text>
      );
      if (reveal >= 1) return el;
      const b = textBox(n);
      return (
        <>
          <clipPath id={id}>
            <rect x={b.x0} y={b.y0} width={b.w * reveal} height={b.h} />
          </clipPath>
          {el}
        </>
      );
    }
    case "group":
      return (
        <g
          opacity={n.opacity}
          transform={n.translate ? `translate(${n.translate[0]} ${n.translate[1]})` : undefined}
        >
          {n.children.map((c, i) => (
            <Item key={i} n={c} id={`${id}-${i}`} bg={bg} onChoose={onChoose} />
          ))}
        </g>
      );
    case "choice": {
      const live = !!onChoose;
      return (
        <g
          data-choice={n.id}
          style={live ? { cursor: "pointer" } : undefined}
          role={live ? "button" : undefined}
          tabIndex={live ? 0 : undefined}
          onClick={live ? () => onChoose(n.id, n.correct) : undefined}
          onKeyDown={live ? (e) => (e.key === "Enter" || e.key === " ") && onChoose(n.id, n.correct) : undefined}
        >
          <rect
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            rx={Math.min(16, n.h / 2)}
            fill={n.correct && !live ? "#16a34a22" : "#ffffff10"}
            stroke={n.correct && !live ? "#16a34a" : "#94a3b8"}
            strokeWidth={2}
          />
          <text
            x={n.x + n.w / 2}
            y={n.y + n.h / 2}
            dominantBaseline="central"
            textAnchor="middle"
            fontFamily={family("sans")}
            fontSize={Math.min(28, n.h * 0.4)}
            fontWeight={400}
            fill={inkFor(bg)}
          >
            {n.label}
          </text>
        </g>
      );
    }
  }
}

// Pure mapping of one display list to SVG. No state, no timing.
export function DisplayListSvg({ list, onChoose, fontCss }: DisplayListSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${list.width} ${list.height}`}
      width="100%"
      height="100%"
      style={{ display: "block", background: list.background }}
    >
      {fontCss ? <style>{fontCss}</style> : null}
      <rect width={list.width} height={list.height} fill={list.background} />
      {list.nodes.map((n, i) => (
        <Item key={i} n={n} id={`${uid}-${i}`} bg={list.background} onChoose={onChoose} />
      ))}
    </svg>
  );
}
