"""Latency versus utilisation: the hockey stick of an M/M/1 queue, with a moving operating point.

Params (all optional):
  service_ms  float  20       time to serve one request with no waiting
  stops       str    "0.5,0.8,0.9,0.95"   utilisations (0-1) the point visits, in order
  cap         float  20       y axis tops out at cap x service_ms
  seed        str    "interval"  unused (kept so every scene takes a seed)
Latency = service_ms / (1 - utilisation).
"""
from __future__ import annotations

import numpy as np
from manim import VGroup, Create, DashedLine, Dot, FadeIn, FadeOut, Scene, smooth

from .common import (DATA, FAINT, GO, INK, LIVE, MUTED, PAPER, WRONG, fmt_ms, header, label, parse_floats,
                     poly, seg)

X0, X1, Y0, Y1 = -3.0, 3.2, -2.5, 1.9


class QueueingCurve(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.service = float(p.get("service_ms", 20))
        self.cap = max(2.0, float(p.get("cap", 20)))
        self.stops = [min(max(v, 0.05), 0.985) for v in parse_floats(p.get("stops"), [0.5, 0.8, 0.9, 0.95])]
        super().__init__(**kwargs)

    def xy(self, rho: float) -> np.ndarray:
        lat = min(1 / (1 - rho), self.cap)
        return np.array([X0 + rho * (X1 - X0), Y0 + (lat - 1) / (self.cap - 1) * (Y1 - Y0), 0.0])

    def construct(self):
        self.camera.background_color = PAPER
        title, cap = header("Latency vs utilisation", "same server, same work: only the load changes")
        self.play(FadeIn(title), FadeIn(cap), run_time=0.8)

        axes = [seg((X0, Y0), (X1, Y0), INK, 4), seg((X0, Y0), (X0, Y1 + 0.2), INK, 4)]
        ticks = [label("0%", X0, Y0 - 0.35, 22, MUTED), label("50%", X0 + 0.5 * (X1 - X0), Y0 - 0.35, 22, MUTED),
                 label("100%", X1, Y0 - 0.35, 22, MUTED),
                 label("how busy the server is", (X0 + X1) / 2, Y0 - 0.8, 24, MUTED),
                 label("latency", X0 + 0.65, Y1 + 0.4, 24, MUTED)]
        self.play(*[Create(a) for a in axes], *[FadeIn(t) for t in ticks], run_time=1.0)

        rhos = np.linspace(0.0, 0.985, 80)
        curve = poly([self.xy(r) for r in rhos], DATA, 6)
        self.play(Create(curve, rate_func=smooth), run_time=2.0)

        dot = Dot(self.xy(0.02), radius=0.17, color=GO).set_stroke(INK, 3)
        self.play(FadeIn(dot, scale=0.5), run_time=0.3)
        prev = None
        for rho in self.stops:
            pt = self.xy(rho)
            lat = self.service / (1 - rho)
            hot = rho >= 0.85
            guide = DashedLine([pt[0], Y0, 0], pt, color=FAINT, stroke_width=3)
            txt = VGroup(label(f"{rho * 100:.0f}% busy", 0.1, 1.15, 30, WRONG if hot else INK, True),
                         label(f"{fmt_ms(lat)} per request ({lat / self.service:.0f}x)", 0.1, 0.65, 26,
                               WRONG if hot else INK, True))
            if prev is not None:
                self.play(FadeOut(prev[0]), FadeOut(prev[1]), run_time=0.25)
            anims = [dot.animate.move_to(pt).set_color(LIVE if hot else GO), FadeIn(guide), FadeIn(txt)]
            self.play(*anims, run_time=0.9)
            self.wait(0.6)
            prev = (txt, guide)
        self.wait(1.0)
