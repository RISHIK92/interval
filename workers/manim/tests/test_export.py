"""Determinism + GeometryClip shape (packages/core/src/resolved.ts, display.ts)."""
import re

from interval_manim import dumps, export_clip
from interval_manim.scenes import HashRing

PARAMS = {"nodes": 5, "keys": 12, "highlight": 2}
D_RE = re.compile(r"^(M-?\d+(\.\d)? -?\d+(\.\d)?(C(-?\d+(\.\d)? ?){6})+)+$")
PAINT = {"stroke": str, "strokeWidth": (int, float), "fill": str, "opacity": (int, float),
         "dash": list, "lineCap": str}


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def check_paint(p):
    assert isinstance(p, dict)
    for k, v in p.items():
        assert k in PAINT and isinstance(v, PAINT[k]), (k, v)
        if k in ("stroke", "fill"):
            assert re.fullmatch(r"#[0-9a-f]{6}", v), v


def check_node(n):
    t = n["t"]
    if t == "path":
        assert set(n) <= {"t", "d", "paint", "draw"}
        assert D_RE.match(n["d"]), n["d"][:80]
        check_paint(n["paint"])
    elif t == "circle":
        assert set(n) == {"t", "cx", "cy", "r", "paint"}
        assert all(_num(n[k]) for k in ("cx", "cy", "r"))
        check_paint(n["paint"])
    elif t == "text":
        req = {"t", "x", "y", "text", "size", "weight", "font", "color", "anchor"}
        assert req <= set(n) <= req | {"reveal", "opacity", "letterSpacing"}
        assert n["weight"] in (400, 700) and n["font"] in ("sans", "mono", "hand")
        assert n["anchor"] in ("start", "middle") and isinstance(n["text"], str)
    elif t == "group":
        for c in n["children"]:
            check_node(c)
    else:
        raise AssertionError(f"unexpected node type {t}")


def check_clip(c):
    assert set(c) == {"scene", "params", "fps", "duration", "box", "frames"}
    assert isinstance(c["scene"], str) and c["fps"] > 0 and c["duration"] > 0
    assert all(isinstance(v, (str, int, float)) for v in c["params"].values())
    assert set(c["box"]) == {"w", "h"}
    ts = [f["t"] for f in c["frames"]]
    assert ts == sorted(ts) and ts[0] == 0 and ts[-1] <= c["duration"]
    for f in c["frames"]:
        assert set(f) == {"t", "nodes"}
        for n in f["nodes"]:
            check_node(n)


def test_deterministic_and_valid():
    a = dumps(export_clip(HashRing, PARAMS))
    b = dumps(export_clip(HashRing, PARAMS))
    assert a == b
    import json
    clip = json.loads(a)
    check_clip(clip)
    assert clip["scene"] == "HashRing" and clip["box"] == {"w": 1000, "h": 1000}
    # Ring circle + 5 nodes + 12 keys are on screen once the keys have landed.
    last = clip["frames"][-1]["nodes"]
    assert sum(n["t"] == "circle" for n in last) == 1 + 4 + 12
    assert any(n["t"] == "text" and n["text"] == "Consistent hashing" for n in last)


def test_params_change_output():
    a = export_clip(HashRing, {"nodes": 4, "keys": 6, "seed": "x"})
    b = export_clip(HashRing, {"nodes": 4, "keys": 6, "seed": "y"})
    assert dumps(a) != dumps(b)
