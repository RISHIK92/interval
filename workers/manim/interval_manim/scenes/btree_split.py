"""A B-tree growing: keys are inserted, a full node splits, the middle key moves up, height grows.

Params (all optional):
  max_keys  int  3    keys a node holds before it must split (2-4)
  inserts   int  10   keys inserted (4-14); the key values are seeded 10..99
  seed      str  "interval"
Each insert shows the tree after the insert; an overflowing node is flagged, then the split is shown.
"""
from __future__ import annotations

from manim import FadeIn, FadeOut, Scene, VGroup

from .common import DATA, GO, INK, LIVE, MUTED, PAPER, WELL, WRONG, box, header, label, seg, uniform

CELL, PAD, GAP = 0.56, 0.14, 0.18


class _N:
    def __init__(self, keys=None, kids=None):
        self.keys, self.kids = keys or [], kids or []

    @property
    def leaf(self):
        return not self.kids


def _insert(node: _N, k: int, cap: int):
    """Insert; returns (mid, right) when node split. Overflowing node is kept visible via `over`."""
    if node.leaf:
        node.keys.append(k)
        node.keys.sort()
    else:
        i = sum(1 for x in node.keys if x < k)
        res = _insert(node.kids[i], k, cap)
        if res:
            mid, right = res
            node.keys.insert(i, mid)
            node.kids.insert(i + 1, right)
    if len(node.keys) > cap:
        m = len(node.keys) // 2
        right = _N(node.keys[m + 1:], node.kids[m + 1:])
        mid = node.keys[m]
        node.keys, node.kids = node.keys[:m], node.kids[:m + 1]
        return mid, right
    return None


def _height(n: _N) -> int:
    return 1 if n.leaf else 1 + _height(n.kids[0])


def _width(n: _N) -> float:
    return len(n.keys) * CELL + 2 * PAD


def _layout(n: _N, depth: int, x0: float, out: list):
    """Place subtree starting at x0; returns (right edge, centre x)."""
    if n.leaf:
        w = _width(n)
        out.append((n, depth, x0 + w / 2))
        return x0 + w, x0 + w / 2
    edge, cs = x0, []
    for j, k in enumerate(n.kids):
        edge, c = _layout(k, depth + 1, edge + (GAP if j else 0), out)
        cs.append(c)
    out.append((n, depth, (cs[0] + cs[-1]) / 2))
    return edge, (cs[0] + cs[-1]) / 2


class BTreeSplit(Scene):
    def __init__(self, params: dict | None = None, **kwargs):
        p = params or {}
        self.cap = min(max(2, int(p.get("max_keys", 3))), 4)
        self.count = min(max(4, int(p.get("inserts", 10))), 14)
        self.seed = str(p.get("seed", "interval"))
        super().__init__(**kwargs)

    def keys(self) -> list[int]:
        pool = sorted(range(10, 100), key=lambda v: uniform(self.seed, f"key-{v}"))
        return pool[: self.count]

    def draw(self, root: _N, new_key: int | None, flag: _N | None, note: str, note_color: str) -> VGroup:
        pos: list = []
        _layout(root, 0, 0.0, pos)
        width = max(c + _width(n) / 2 for n, _, c in pos) - min(c - _width(n) / 2 for n, _, c in pos)
        left = min(c - _width(n) / 2 for n, _, c in pos)
        shift = -(left + width / 2)
        scale = min(1.0, 7.4 / width)
        top = 1.3
        row = 1.75
        g = VGroup()
        place = {}
        for n, d, c in pos:
            place[id(n)] = ((c + shift) * scale, top - d * row)
        for n, d, c in pos:
            x, y = place[id(n)]
            for k in n.kids:
                kx, ky = place[id(k)]
                g.add(seg((x, y - 0.36), (kx, ky + 0.36), MUTED, 3))
        for n, d, c in pos:
            x, y = place[id(n)]
            w = _width(n) * scale
            hot = n is flag
            g.add(box(w, 0.72, x, y, WELL if not hot else WELL, LIVE if hot else INK, 5 if hot else 3, 0.06))
            for i, k in enumerate(n.keys):
                kx = x - w / 2 + (PAD + CELL * (i + 0.5)) * scale
                new = k == new_key
                g.add(label(str(k), kx, y, int(28 * scale), GO if new else INK, True))
        h = label(f"height {_height(root)}", 2.75, 2.15, 26, DATA, True)
        g.add(h)
        g.add(label(note, 0, -2.9, 26, note_color, True))
        return g

    def construct(self):
        self.camera.background_color = PAPER
        title, cap = header("B-tree insert and split", f"each node holds at most {self.cap} keys")
        self.play(FadeIn(title), FadeIn(cap), run_time=0.8)
        root = _N()
        cur = None
        for idx, k in enumerate(self.keys()):
            # Snapshot 1: key lands in its leaf (flag it if it overflows).
            tree_before = _clone(root)
            node = tree_before
            while not node.leaf:
                node = node.kids[sum(1 for x in node.keys if x < k)]
            node.keys.append(k)
            node.keys.sort()
            over = node if len(node.keys) > self.cap else None
            note = f"insert {k}: node is full" if over else f"insert {k}"
            snaps = [self.draw(tree_before, k, over, note, LIVE if over else GO)]
            res = _insert(root, k, self.cap)
            if res:
                mid, right = res
                root = _N([mid], [root, right])
            if over:
                snaps.append(self.draw(root, None, None, f"split: {mid} moves up" if res else "split: middle key moves up", DATA))
            for s in snaps:
                self.play(*([FadeOut(cur)] if cur is not None else []), FadeIn(s), run_time=0.4)
                cur = s
                self.wait(0.45 if len(snaps) == 1 else 0.7)
        self.wait(1.0)


def _clone(n: _N) -> _N:
    return _N(list(n.keys), [_clone(k) for k in n.kids])
