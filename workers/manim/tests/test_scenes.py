"""The math scenes: deterministic, valid GeometryClip, 6-15 s, Interval theme tokens only.

The same clips are parsed against the core schema in packages/core/src/geometry-clips.test.ts.
"""
import json

import pytest
from test_export import check_clip

from interval_manim import dumps, export_clip
from interval_manim.scenes import SCENES

NEW = ["QueueingCurve", "QuorumOverlap", "BTreeSplit", "LatencyDistribution", "BackoffJitter"]
TOKENS = {"#101217", "#666c78", "#454a55", "#3462e8", "#12a150", "#e5404a", "#c62f38", "#cdd1d8",
          "#f3f4f6", "#ffffff"}


def _rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def _is_token_or_blend(c):
    """A token, or a mid-transition mix of two tokens (Manim interpolates colours while fading)."""
    cs = _rgb(c)
    toks = [_rgb(t) for t in TOKENS]
    for a in toks:
        for b in toks:
            d = [y - x for x, y in zip(a, b)]
            n = sum(v * v for v in d)
            t = 0 if n == 0 else max(0, min(1, sum((x - p) * v for x, p, v in zip(cs, a, d)) / n))
            if all(abs(p + t * v - x) <= 3 for x, p, v in zip(cs, a, d)):
                return True
    return False


def _colours(nodes):
    for n in nodes:
        if n["t"] == "group":
            yield from _colours(n["children"])
        elif n["t"] == "text":
            yield n["color"]
        else:
            yield from (n["paint"][k] for k in ("stroke", "fill") if k in n["paint"])


@pytest.mark.parametrize("name", NEW)
def test_scene_deterministic_valid_themed(name):
    a = dumps(export_clip(SCENES[name], {}))
    b = dumps(export_clip(SCENES[name], {}))
    assert a == b
    clip = json.loads(a)
    check_clip(clip)
    assert clip["scene"] == name and 6 <= clip["duration"] <= 15, clip["duration"]
    used = {c for f in clip["frames"] for c in _colours(f["nodes"])}
    bad = {c for c in used if not _is_token_or_blend(c)}
    assert not bad, bad
    held = {c for c in _colours(clip["frames"][-1]["nodes"])}
    assert held <= TOKENS, held - TOKENS
    sizes = [n["size"] for f in clip["frames"] for n in f["nodes"] if n["t"] == "text"]
    assert min(sizes) >= 22 / 72 * 125 - 0.1, min(sizes)  # 22 pt: 38 px in a 1080 px frame


@pytest.mark.parametrize("name,params", [
    ("QueueingCurve", {"service_ms": 50}), ("QuorumOverlap", {"n": 5, "r": 2, "w": 2}),
    ("BTreeSplit", {"max_keys": 2, "inserts": 8}), ("LatencyDistribution", {"seed": "x"}),
    ("BackoffJitter", {"seed": "x", "clients": 4})])
def test_params_change_output(name, params):
    assert dumps(export_clip(SCENES[name], params)) != dumps(export_clip(SCENES[name], {}))
