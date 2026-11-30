"""Quorum overlap: write to W of N replicas, read from R of N, and why R + W > N guarantees the
read meets the latest write.

Params (all optional):
  n     int  5   replicas (3-9)
  r     int  3   replicas a read waits for
  w     int  3   replicas a write waits for
  seed  str  "interval"   picks which replicas answer
The write set is seeded. The read set is the worst case: it avoids written replicas first, so
it overlaps only if it has to (R + W > N). Set r + w <= n to see a stale read.
"""
from __future__ import annotations

from manim import FadeIn, FadeOut, Scene

from .common import DATA, GO, INK, MUTED, PAPER, WELL, WRONG, box, header, label, uniform, seg


class QuorumOverlap(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.n = min(max(3, int(p.get("n", 5))), 9)
        self.r = min(max(1, int(p.get("r", 3))), self.n)
        self.w = min(max(1, int(p.get("w", 3))), self.n)
        self.seed = str(p.get("seed", "interval"))
        super().__init__(**kwargs)

    def construct(self):
        self.camera.background_color = PAPER
        n, r, w = self.n, self.r, self.w
        rank = sorted(range(n), key=lambda i: uniform(self.seed, f"w-{i}"))
        wset = set(rank[:w])
        rrank = sorted(range(n), key=lambda i: (i in wset, uniform(self.seed, f"r-{i}")))
        rset = set(rrank[:r])
        overlap = wset & rset

        title, cap = header("Quorum overlap", f"{n} replicas, write to {w}, read from {r}")
        self.play(FadeIn(title), FadeIn(cap), run_time=0.8)

        cw = min(1.3, 7.2 / n)
        xs = [(i - (n - 1) / 2) * cw for i in range(n)]
        cells = [box(cw * 0.86, 1.0, xs[i], 0.2) for i in range(n)]
        vers = [label("v1", xs[i], 0.2, 28, MUTED, True) for i in range(n)]
        names = [label(f"R{i + 1}", xs[i], -0.65, 22, MUTED) for i in range(n)]
        self.play(*[FadeIn(c) for c in cells], *[FadeIn(v) for v in vers], *[FadeIn(t) for t in names], run_time=1.0)
        self.wait(0.3)

        wl = label(f"write v2 to W = {w}", 0, 1.75, 28, GO, True)
        self.play(FadeIn(wl), *[cells[i].animate.set_fill(GO).set_stroke(GO) for i in sorted(wset)],
                  *[FadeOut(vers[i]) for i in wset], run_time=0.8)
        new = {i: label("v2", xs[i], 0.2, 28, PAPER, True) for i in wset}
        self.play(*[FadeIn(t) for t in new.values()], run_time=0.5)
        self.wait(0.5)

        rl = label(f"read from R = {r}", 0, -1.8, 28, DATA, True)
        self.play(FadeIn(rl), *[cells[i].animate.set_stroke(DATA, 9) for i in sorted(rset)], run_time=0.9)
        self.wait(0.6)

        rule = f"{r} + {w} {'>' if r + w > n else '<='} {n}"
        if overlap:
            res = label(f"{rule}: the sets overlap, read sees v2", 0, -2.65, 28, GO, True)
            marks = [label("both", xs[i], -1.15, 22, DATA, True) for i in sorted(overlap)]
        else:
            res = label(f"{rule}: no overlap, read is stale (v1)", 0, -2.65, 28, WRONG, True)
            marks = []
        self.play(FadeIn(res), *[FadeIn(m) for m in marks], run_time=0.8)
        self.wait(2.0)
        sub = label(f"overlap needs R + W > N ({n})", 0, -3.35, 24, MUTED)
        self.play(FadeIn(sub), run_time=0.5)
        self.wait(1.5)
