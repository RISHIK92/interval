"""Latency histogram with p50 / mean / p99 markers and the slow tail highlighted.

Params (all optional):
  median_ms  float  80    typical request
  spread     float  0.4   log-normal sigma: bigger = wider body
  slow_pct   float  4     percent of requests that hit a slow path (cache miss, GC, retry)
  slow_mult  float  6     how many times slower the slow path is
  samples    int    600   requests drawn
  bins       int    30    histogram bars
  seed       str    "interval"
"""
from __future__ import annotations

import math

import numpy as np
from manim import DOWN, Create, DashedLine, FadeIn, GrowFromEdge, LaggedStart, Rectangle, Scene

from .common import (DATA, GO, INK, LIVE, MUTED, PAPER, WRONG, fmt_ms, header, inv_normal, label, seg, uniform)

X0, X1, Y0, Y1 = -3.4, 3.4, -2.3, 1.4


class LatencyDistribution(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.median = float(p.get("median_ms", 80))
        self.sigma = float(p.get("spread", 0.4))
        self.slow_pct = float(p.get("slow_pct", 4))
        self.slow_mult = float(p.get("slow_mult", 6))
        self.n = max(100, int(p.get("samples", 600)))
        self.bins = max(8, int(p.get("bins", 30)))
        self.seed = str(p.get("seed", "interval"))
        super().__init__(**kwargs)

    def samples(self) -> np.ndarray:
        out = []
        for i in range(self.n):
            v = self.median * math.exp(self.sigma * inv_normal(uniform(self.seed, f"lat-{i}")))
            if uniform(self.seed, f"slow-{i}") < self.slow_pct / 100:
                v *= self.slow_mult * (0.8 + 0.4 * uniform(self.seed, f"mult-{i}"))
            out.append(v)
        return np.array(sorted(out))

    def construct(self):
        self.camera.background_color = PAPER
        xs = self.samples()
        p50, p99, mean = float(np.percentile(xs, 50)), float(np.percentile(xs, 99)), float(xs.mean())
        xmax = float(math.ceil(float(np.percentile(xs, 99.5)) * 1.15 / 50.0) * 50)
        edges = np.linspace(0, xmax, self.bins + 1)
        counts, _ = np.histogram(xs[xs <= xmax], bins=edges)
        peak = counts.max()

        def X(ms: float) -> float:
            return X0 + ms / xmax * (X1 - X0)

        title, cap = header("Latency distribution", f"{self.n} requests: most are fast, a few are not")
        self.play(FadeIn(title), FadeIn(cap), run_time=0.8)
        axis = seg((X0, Y0), (X1, Y0), INK, 4)
        ticks = [label("0", X0, Y0 - 0.35, 22, MUTED), label(fmt_ms(xmax / 2), X(xmax / 2), Y0 - 0.35, 22, MUTED),
                 label(fmt_ms(xmax), X1 - 0.2, Y0 - 0.35, 22, MUTED),
                 label("response time", 0, Y0 - 0.8, 24, MUTED)]
        self.play(Create(axis), *[FadeIn(t) for t in ticks], run_time=0.8)

        bw = (X1 - X0) / self.bins
        bars = []
        for i, c in enumerate(counts):
            h = max(c / peak * (Y1 - Y0), 0.001)
            r = Rectangle(width=bw * 0.92, height=h, stroke_width=0, fill_color=DATA, fill_opacity=1)
            r.move_to([X0 + (i + 0.5) * bw, Y0 + h / 2, 0])
            bars.append(r)
        self.play(LaggedStart(*[GrowFromEdge(b, DOWN) for b in bars], lag_ratio=0.06), run_time=2.4)
        self.wait(0.4)

        top = Y1 + 0.35
        l50 = DashedLine([X(p50), Y0, 0], [X(p50), top, 0], color=GO, stroke_width=5)
        t50 = label(f"p50 {fmt_ms(p50)}", X(p50), top + 0.3, 26, GO, True)
        self.play(Create(l50), FadeIn(t50), run_time=0.8)
        lm = DashedLine([X(mean), Y0, 0], [X(mean), top - 0.6, 0], color=MUTED, stroke_width=4)
        tm = label(f"mean {fmt_ms(mean)}", X(mean) + 1.0, top - 0.3, 22, MUTED)
        self.play(Create(lm), FadeIn(tm), run_time=0.7)
        self.wait(0.4)

        l99 = DashedLine([X(p99), Y0, 0], [X(p99), top, 0], color=LIVE, stroke_width=5)
        t99 = label(f"p99 {fmt_ms(p99)}", min(X(p99) + 0.3, 2.6), top + 0.3, 26, WRONG, True)
        shade = Rectangle(width=X1 - X(p99), height=Y1 - Y0 + 0.35, stroke_width=0, fill_color=LIVE, fill_opacity=0.12)
        shade.move_to([(X(p99) + X1) / 2, (Y0 + top) / 2, 0])
        tail = [b for i, b in enumerate(bars) if edges[i + 1] > p99 and counts[i] > 0]
        self.play(Create(l99), FadeIn(t99), FadeIn(shade), *[b.animate.set_fill(LIVE) for b in tail], run_time=1.0)
        note = label(f"1 in 100 requests is slower than {fmt_ms(p99)}", 0, -3.6, 24, WRONG, True)
        self.play(FadeIn(note), run_time=0.6)
        self.wait(1.8)
