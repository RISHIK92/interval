"""Retry timelines with and without jitter: synchronised retries stampede, jittered ones spread out.

Params (all optional):
  clients  int    6     clients whose first attempt fails at t = 0 (2-8)
  base_ms  float  100   first backoff; the k-th wait is base * 2^k
  retries  int    5     retries per client (2-7)
  jitter   float  0.5   spread of the jittered wait: base * 2^k * U(1 - jitter, 1 + jitter), 0.05-1
  seed     str    "interval"
Top lane: every client waits exactly base * 2^k. Bottom lane: the same wait times a random factor.
Bars under each lane count attempts per time slot (40 slots; the shared first failure is not counted).
"""
from __future__ import annotations

from manim import DOWN, Dot, FadeIn, GrowFromEdge, LaggedStart, Rectangle, Scene

from .common import DATA, FAINT, GO, INK, LIVE, MUTED, PAPER, fmt_ms, header, label, seg, uniform

X0, X1 = -3.0, 3.4
SLOTS = 40


class BackoffJitter(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.clients = min(max(2, int(p.get("clients", 6))), 8)
        self.base = float(p.get("base_ms", 100))
        self.retries = min(max(2, int(p.get("retries", 5))), 7)
        self.jitter = min(max(float(p.get("jitter", 0.5)), 0.05), 1.0)
        self.seed = str(p.get("seed", "interval"))
        super().__init__(**kwargs)

    def times(self, jitter: bool) -> list[list[float]]:
        rows = []
        for c in range(self.clients):
            t, row = 0.0, [0.0]
            for k in range(self.retries):
                w = self.base * 2 ** k
                t += w * (1 - self.jitter + 2 * self.jitter * uniform(self.seed, f"c{c}-k{k}")) if jitter else w
                row.append(t)
            rows.append(row)
        return rows

    def counts(self, rows, tmax: float) -> list[int]:
        out = [0] * SLOTS
        for row in rows:
            for t in row[1:]:  # the shared first failure at t = 0 is not a retry
                out[min(int(t / tmax * SLOTS), SLOTS - 1)] += 1
        return out

    def lane(self, name: str, top: float, rows, tmax: float, unit: float, peak_color: str, note: str):
        def X(t: float) -> float:
            return X0 + t / tmax * (X1 - X0)

        step = 0.16
        lab = label(name, 0, top, 26, INK, True)
        lab.move_to([X0 + lab.width / 2, top, 0])
        dots = sorted(((t, c) for c, row in enumerate(rows) for t in row[1:]))
        dot_objs = [Dot([X(t), top - 0.45 - c * step, 0], radius=0.065, color=DATA) for t, c in dots]
        base_y = top - 0.45 - (self.clients - 1) * step - 0.3
        axis = seg((X0, base_y), (X1, base_y), FAINT, 3)
        slot_w = (X1 - X0) / SLOTS
        counts = self.counts(rows, tmax)
        bars = []
        for i, c in enumerate(counts):
            if c:
                r = Rectangle(width=slot_w * 0.8, height=c * unit, stroke_width=0,
                              fill_color=peak_color if c == max(counts) else DATA, fill_opacity=1)
                r.move_to([X0 + (i + 0.5) * slot_w, base_y - 0.04 - c * unit / 2, 0])
                bars.append(r)
        txt = label(f"{note}: {max(counts)} at once", 0, top, 24, peak_color, True)
        txt.move_to([X1 - txt.width / 2, top, 0])
        return lab, dot_objs, axis, bars, txt

    def construct(self):
        self.camera.background_color = PAPER
        title, cap = header("Retry with jitter", f"{self.clients} clients fail together, then retry with backoff")
        self.play(FadeIn(title), FadeIn(cap), run_time=0.8)
        a_rows, b_rows = self.times(False), self.times(True)
        tmax = max(max(r) for r in a_rows + b_rows)
        unit = 0.7 / max(max(self.counts(a_rows, tmax)), max(self.counts(b_rows, tmax)))
        axis_lab = label(f"time after the failure, 0 to {fmt_ms(tmax)}", 0, -3.45, 22, MUTED)
        self.play(FadeIn(axis_lab), run_time=0.3)
        for top, rows, name, pk, note in ((2.3, a_rows, "No jitter", LIVE, "retry storm"),
                                          (-0.6, b_rows, f"Jitter +/-{self.jitter * 100:.0f}%", GO, "spread out")):
            lab, dots, axis, bars, txt = self.lane(name, top, rows, tmax, unit, pk, note)
            self.play(FadeIn(lab), FadeIn(axis), run_time=0.5)
            self.play(LaggedStart(*[FadeIn(d, scale=0.4) for d in dots], lag_ratio=0.5 / max(len(dots) / 8, 1)),
                      run_time=2.4)
            self.play(LaggedStart(*[GrowFromEdge(b, DOWN) for b in bars], lag_ratio=0.1), FadeIn(txt), run_time=1.2)
            self.wait(0.6)
        self.wait(1.2)
