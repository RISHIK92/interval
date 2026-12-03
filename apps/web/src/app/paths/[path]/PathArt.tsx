// The path page's hero (owner, 2026-12-03): the path as a line, its sections the
// stations (behind, here, ahead) and the last checkpoint its terminus, in the same
// metro-map language as the feed's path card, on the page's own surfaces so it holds
// in light and dark. A path has no topic of its own here, so it takes the paths'
// neutral family, as BookArt does. Decorative: the progress text says the same.
export type Station = "done" | "now" | "ahead";

const MAX = 10;
const X0 = 26;
const X1 = 314;
const lineY = (x: number) =>
  62 + 16 * Math.sin(((x - X0) / (X1 - X0)) * 2 * Math.PI);
const course = (from: number, to: number) => {
  const points: string[] = [];
  for (let x = from; x < to; x += 4)
    points.push(`${x.toFixed(1)},${lineY(x).toFixed(1)}`);
  points.push(`${to.toFixed(1)},${lineY(to).toFixed(1)}`);
  return points.join(" ");
};
const LINE = "var(--distributed-systems-left)";
const CARD = "var(--card)";

export function PathArt({ stations: all }: { stations: Station[] }) {
  // More sections than fit read as the first ones; the art is a picture, not a count.
  const stations = all.slice(0, MAX);
  const finished = stations.length > 0 && stations.every((s) => s === "done");
  const step = (X1 - X0) / Math.max(stations.length, 1);
  const xs = stations.map((_, i) => X0 + i * step);
  const at = stations.indexOf("now");
  // No section in progress (a done one waiting on a checkpoint without questions, or the
  // current one past MAX): the pin stays after the last done station.
  const lastDone = stations.lastIndexOf("done");
  const here = finished ? X1 : (xs[at === -1 ? lastDone : at] ?? X0);
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden px-4 pt-3"
      style={{ background: "var(--distributed-systems-tint)" }}
    >
      <span className="absolute inset-0 [background-image:radial-gradient(var(--distributed-systems-line)_1px,transparent_1px)] [background-size:18px_18px] opacity-25" />
      <svg
        viewBox="0 0 340 100"
        className="relative mx-auto block h-[6.5rem] w-full max-w-[34rem]"
      >
        <polyline
          points={course(X0, X1)}
          fill="none"
          stroke={LINE}
          strokeOpacity="0.3"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={course(X0, here)}
          fill="none"
          stroke={LINE}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {stations.map((s, i) => {
          const x = xs[i] ?? X0;
          return (
            <circle
              key={x}
              cx={x}
              cy={lineY(x)}
              r={s === "now" ? 8 : 5.5}
              fill={s === "done" ? LINE : CARD}
              stroke={LINE}
              strokeOpacity={s === "ahead" ? 0.55 : 1}
              strokeWidth={s === "now" ? 4 : 3}
            />
          );
        })}
        {/* The terminus: the path's last checkpoint. */}
        <rect
          x={X1 - 11}
          y={lineY(X1) - 11}
          width="22"
          height="22"
          rx="6"
          fill={finished ? LINE : CARD}
          stroke={LINE}
          strokeWidth="3"
        />
        <path
          d={`M${String(X1 - 4)} ${String(lineY(X1) + 6)}V${String(lineY(X1) - 6)}h7l-1.5 3 1.5 3h-7`}
          fill="none"
          stroke={finished ? CARD : LINE}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* You are here, softly pulsing where motion is welcome. */}
        <circle
          cx={here}
          cy={lineY(here)}
          r="13"
          fill={LINE}
          opacity="0.2"
          className="origin-center [transform-box:fill-box] motion-safe:animate-ping"
        />
        <polygon
          points={`${String(here - 6)},${String(lineY(here) - 24)} ${String(here + 6)},${String(lineY(here) - 24)} ${String(here)},${String(lineY(here) - 12)}`}
          fill={LINE}
        />
        <circle cx={here} cy={lineY(here) - 30} r="10" fill={LINE} />
        <circle cx={here} cy={lineY(here) - 30} r="4" fill={CARD} />
      </svg>
    </div>
  );
}
