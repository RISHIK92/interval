import type { DisplayList } from "@interval/video-core";

// Stand-in for core frame() while core is being written: exercises every node kind.
export const FIXTURE_TOTAL = 6;
export function fixtureFrame(t: number): DisplayList {
  const k = (a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  return {
    width: 1920,
    height: 1080,
    background: "#0f172a",
    nodes: [
      { t: "text", x: 960, y: 160, text: "Fixture: load balancer", size: 72, weight: 700, font: "sans", color: "#f8fafc", anchor: "middle", reveal: k(0, 1.5), letterSpacing: 0.01 },
      { t: "group", opacity: k(0.5, 1.5), translate: [0, (1 - k(0.5, 1.5)) * 40], children: [
        { t: "circle", cx: 300, cy: 540, r: 60, paint: { fill: "#38bdf8" } },
        { t: "text", x: 300, y: 650, text: "client", size: 36, weight: 400, font: "hand", color: "#e2e8f0", anchor: "middle" },
      ] },
      { t: "path", d: "M 370 540 C 600 540 700 340 900 340", paint: { stroke: "#fbbf24", strokeWidth: 8, lineCap: "round" }, draw: k(1, 3) },
      { t: "path", d: "M 370 540 C 600 540 700 740 900 740", paint: { stroke: "#f472b6", strokeWidth: 8, lineCap: "round", dash: [18, 12] }, draw: k(1.5, 3.5) },
      { t: "text", x: 960, y: 560, text: "server = hash(ip) % n", size: 40, weight: 400, font: "mono", color: "#a7f3d0", anchor: "start", reveal: k(2, 4) },
      { t: "choice", id: "a", x: 1200, y: 800, w: 500, h: 90, label: "Round robin", correct: true },
    ],
  };
}
