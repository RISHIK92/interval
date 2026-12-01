"""Shared helpers for Interval Manim scenes: theme roles, text, seeded randomness.

Colours are Interval's light-theme tokens (@interval/tokens), named by the roles the core
palette uses (ink, muted, data, go, live, wrong, faint, well). Scenes use only these names,
never raw hex. Text is Outfit; the smallest label is 22 pt (about 38 px in a 1080 px frame).
"""
from __future__ import annotations

import hashlib

from manim import Line, RoundedRectangle, Text, VMobject

# ---- theme roles (light-theme token values)
INK = "#101217"      # ink
MUTED = "#666c78"    # ink-muted
SOFT = "#454a55"     # ink-soft
DATA = "#3462e8"     # select / role "data"
GO = "#12a150"       # go
LIVE = "#e5404a"     # live
WRONG = "#c62f38"    # wrong
FAINT = "#cdd1d8"    # hairline-strong
WELL = "#f3f4f6"     # well
PAPER = "#ffffff"    # page
SANS = "Outfit"
MIN_FONT = 22


def uniform(seed: str, name: str) -> float:
    """Deterministic U[0,1) from sha256(seed:name)."""
    return int(hashlib.sha256(f"{seed}:{name}".encode()).hexdigest()[:12], 16) / float(16 ** 12)


def label(s: str, x: float, y: float, size: int = 24, color: str = INK, bold: bool = False) -> Text:
    return Text(s, font=SANS, font_size=max(size, MIN_FONT), color=color,
                weight="BOLD" if bold else "NORMAL").move_to([x, y, 0])


def seg(a, b, color: str = INK, width: float = 3) -> Line:
    return Line([a[0], a[1], 0], [b[0], b[1], 0], color=color, stroke_width=width)


def poly(points, color: str = INK, width: float = 5) -> VMobject:
    m = VMobject(color=color, stroke_width=width)
    m.set_points_as_corners([[p[0], p[1], 0] for p in points])
    return m


def box(w: float, h: float, x: float, y: float, fill: str = WELL, stroke: str = INK,
        sw: float = 3, radius: float = 0.08) -> RoundedRectangle:
    r = RoundedRectangle(corner_radius=radius, width=w, height=h, stroke_color=stroke, stroke_width=sw,
                         fill_color=fill, fill_opacity=1)
    return r.move_to([x, y, 0])


def header(title: str, caption: str):
    return label(title, 0, 3.45, 40, INK, True), label(caption, 0, 2.85, 24, MUTED)


def fmt_ms(v: float) -> str:
    return f"{v:.0f} ms" if v < 1000 else f"{v / 1000:.1f} s"


def parse_floats(s, default: list[float]) -> list[float]:
    if s is None or s == "":
        return default
    return [float(x) for x in str(s).split(",") if x.strip()]


def inv_normal(u: float) -> float:
    from scipy.stats import norm
    return float(norm.ppf(min(max(u, 1e-6), 1 - 1e-6)))
