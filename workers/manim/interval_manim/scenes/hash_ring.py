"""Consistent hashing: N nodes and K keys hashed onto a ring; keys walk clockwise to their
owner; then one node leaves and only its keys move on to the next node clockwise.

Params: nodes (int), keys (int), highlight (index of the node that is removed), seed (str/int).
Positions come from sha256(seed:name), so the same params always give the same ring.
"""
from __future__ import annotations

import hashlib
import math

import numpy as np
from manim import (Arc, Circle, Dot, FadeIn, FadeOut, LaggedStart, MoveAlongPath, Scene, Text,
                   Create, AnimationGroup, linear, smooth)

INK, SELECT, GO, LIVE = "#101217", "#3462e8", "#12a150", "#e5404a"
DS, DS_DARK, MUTED, PAPER = "#5b86ff", "#2448c2", "#666c78", "#ffffff"
SANS = "Outfit"
R = 2.6
CENTER = np.array([0.0, -0.35, 0.0])


def hash01(seed: str, name: str) -> float:
    return int(hashlib.sha256(f"{seed}:{name}".encode()).hexdigest()[:12], 16) / float(16 ** 12)


def angle_of(h: float) -> float:
    """Ring position h in [0,1), clockwise from 12 o'clock -> Manim angle (radians, CCW)."""
    return math.pi / 2 - 2 * math.pi * h


def on_ring(h: float, r: float = R) -> np.ndarray:
    a = angle_of(h)
    return CENTER + np.array([r * math.cos(a), r * math.sin(a), 0.0])


def cw_arc(h0: float, h1: float, r: float = R) -> Arc:
    """Clockwise arc along the ring from position h0 to h1."""
    delta = (h1 - h0) % 1.0
    return Arc(radius=r, start_angle=angle_of(h0), angle=-2 * math.pi * delta, arc_center=CENTER)


def owner_of(kh: float, node_hs: list[tuple[int, float]]) -> int:
    after = [(h, i) for i, h in node_hs if h >= kh]
    return min(after)[1] if after else min((h, i) for i, h in node_hs)[1]


class HashRing(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.n_nodes = max(2, int(p.get("nodes", 5)))
        self.n_keys = max(1, int(p.get("keys", 12)))
        self.highlight = int(p.get("highlight", 2)) % self.n_nodes
        self.seed = str(p.get("seed", "interval"))
        super().__init__(**kwargs)

    def construct(self):
        self.camera.background_color = PAPER
        seed = self.seed
        node_h = [(i, hash01(seed, f"node-{i}")) for i in range(self.n_nodes)]
        key_h = [hash01(seed, f"key-{j}") for j in range(self.n_keys)]
        hpos = dict(node_h)

        title = Text("Consistent hashing", font=SANS, font_size=40, color=INK, weight="BOLD")
        title.move_to([0, 3.45, 0])
        caption = Text(f"{self.n_nodes} nodes, {self.n_keys} keys on one hash ring", font=SANS,
                       font_size=24, color=MUTED).move_to([0, 2.85, 0])
        ring = Circle(radius=R, color=INK, stroke_width=4).move_to(CENTER)
        ring.rotate(math.pi / 2, about_point=CENTER)  # start the draw at 12 o'clock
        ring.flip(axis=np.array([0, 1, 0]), about_point=CENTER)  # ...and draw it clockwise
        self.play(FadeIn(title), FadeIn(caption), Create(ring), run_time=1.0)

        nodes, labels = {}, {}
        for i, h in node_h:
            nodes[i] = Dot(on_ring(h), radius=0.2, color=DS, stroke_color=DS_DARK, stroke_width=4,
                           fill_opacity=1).set_stroke(DS_DARK, 4)
            labels[i] = Text(f"N{i}", font=SANS, font_size=24, color=DS_DARK, weight="BOLD").move_to(
                on_ring(h, R + 0.5))
        order = [i for i, _ in sorted(node_h, key=lambda t: t[1])]
        self.play(LaggedStart(*[AnimationGroup(FadeIn(nodes[i], scale=0.5), FadeIn(labels[i])) for i in order],
                              lag_ratio=0.25), run_time=1.2)

        # Keys appear at their own hash, then walk clockwise to the first node.
        keys = [Dot(on_ring(kh), radius=0.09, color=SELECT) for kh in key_h]
        self.play(LaggedStart(*[FadeIn(k, scale=0.3) for k in keys], lag_ratio=0.08), run_time=1.0)
        owner = [owner_of(kh, node_h) for kh in key_h]
        self.play(*[MoveAlongPath(keys[j], cw_arc(key_h[j], hpos[owner[j]]), rate_func=smooth)
                    for j in range(self.n_keys)], run_time=1.6)

        # Stack each node's keys inward toward the centre.
        stack: dict[int, list[int]] = {i: [] for i, _ in node_h}
        for j in sorted(range(self.n_keys), key=lambda j: (owner[j], key_h[j])):
            stack[owner[j]].append(j)

        def slot(i: int, rank: int) -> np.ndarray:
            return on_ring(hpos[i], R - 0.4 - 0.24 * rank)

        self.play(*[keys[j].animate.move_to(slot(i, r)) for i in stack for r, j in enumerate(stack[i])],
                  run_time=0.6)
        self.wait(0.6)

        # Remove one node: only its keys move on, clockwise, to the next node.
        gone = self.highlight
        survivors = [(i, h) for i, h in node_h if i != gone]
        nxt = owner_of(hpos[gone], survivors)
        caption2 = Text(f"N{gone} leaves: only its {len(stack[gone])} key{'' if len(stack[gone]) == 1 else 's'} move{'s' if len(stack[gone]) == 1 else ''} to N{nxt}", font=SANS,
                        font_size=24, color=LIVE).move_to(caption)
        self.play(nodes[gone].animate.set_color(LIVE), labels[gone].animate.set_color(LIVE),
                  FadeOut(caption), FadeIn(caption2), run_time=0.6)
        self.wait(0.4)
        moved = stack[gone]
        self.play(FadeOut(nodes[gone]), FadeOut(labels[gone]),
                  *[keys[j].animate.move_to(on_ring(hpos[gone])).set_color(GO) for j in moved], run_time=0.6)
        if moved:
            self.play(*[MoveAlongPath(keys[j], cw_arc(hpos[gone], hpos[nxt]), rate_func=smooth) for j in moved],
                      run_time=1.4)
            base = len(stack[nxt])
            self.play(*[keys[j].animate.move_to(slot(nxt, base + r)) for r, j in enumerate(moved)], run_time=0.6)
        self.play(nodes[nxt].animate.set_stroke(GO, 6), run_time=0.4)
        self.wait(1.2)
