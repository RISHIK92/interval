"""Export a Manim scene as display-list keyframes (GeometryClip) instead of pixels.

No Manim patches: we hand Scene a `GeometryRenderer` (a CairoRenderer subclass) whose
render/freeze hooks snapshot every visible VMobject's cubic Bézier points instead of
rasterising, and whose file writer is a no-op. Scene.play / update_to_time / the
animation machinery run unchanged, at `fps`, so time is stepped deterministically.

Mapping: the Manim frame is set to frame_height=8 units and frame_width matching the box
aspect, so 1 unit = box.h/8 px. Scene (x, y) -> px (w/2 + x*s, h/2 - y*s) (y flipped).
Consecutive identical frames are dropped (renderers hold the keyframe at t).
"""
from __future__ import annotations

import glob
import json
import os
from typing import Any

import numpy as np

import manimpango
from manim import config, tempconfig
from manim.mobject.geometry.arc import Circle
from manim.mobject.text.text_mobject import MarkupText, Paragraph, Text
from manim.mobject.types.vectorized_mobject import VMobject
from manim.renderer.cairo_renderer import CairoRenderer
from manim.utils.family import extract_mobject_family_members

FONT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fonts")
for _p in sorted(glob.glob(os.path.join(FONT_DIR, "*.ttf"))):
    manimpango.register_font(_p)

FRAME_HEIGHT = 8.0
PT_PER_UNIT = 72.0  # Manim Text: font_size 72 ~ 1 scene unit per em (measured, Outfit/JetBrains Mono)
_DESCENDERS = set("gjpqy,;")


def _r(v: float) -> float:
    v = round(float(v), 1)
    return 0.0 if v == 0 else v  # no "-0.0"


def _num(v: float) -> str:
    v = _r(v)
    return str(int(v)) if v == int(v) else str(v)


class _NullWriter:
    """Stands in for SceneFileWriter: nothing is encoded or written."""

    class _Section:
        skip_animations = False

    def __init__(self, *_a: Any, **_k: Any) -> None:
        self.sections = [self._Section()]

    def __getattr__(self, name: str) -> Any:
        return lambda *a, **k: None


class GeometryRenderer(CairoRenderer):
    def __init__(self, exporter: "_Exporter") -> None:
        super().__init__(file_writer_class=_NullWriter)
        self.exporter = exporter

    def init_scene(self, scene: Any, *a: Any, **k: Any) -> None:
        self.file_writer = _NullWriter()

    def play(self, scene: Any, *args: Any, **kwargs: Any) -> None:
        scene.compile_animation_data(*args, **kwargs)
        scene.begin_animations()
        if scene.is_current_animation_frozen_frame():
            self.freeze_current_frame(scene.duration)
        else:
            scene.play_internal()
        self.num_plays += 1

    # Pixel work is skipped entirely.
    def update_frame(self, *a: Any, **k: Any) -> None:
        pass

    def save_static_frame_data(self, *a: Any, **k: Any) -> None:
        self.static_image = None
        return None

    def render(self, scene: Any, time: float, moving_mobjects: Any = None) -> None:
        self.exporter.snapshot(scene, 1)

    def freeze_current_frame(self, duration: float) -> None:
        self.exporter.snapshot(self.exporter.scene, int(duration * self.exporter.fps))

    def scene_finished(self, scene: Any) -> None:
        pass


class _Exporter:
    def __init__(self, fps: int, box: tuple[int, int]) -> None:
        self.fps = fps
        self.w, self.h = box
        self.s = self.h / FRAME_HEIGHT
        self.n = 0  # frames emitted so far
        self.frames: list[dict] = []
        self._last: str | None = None
        self.scene: Any = None

    # ---- coordinates
    def px(self, p: np.ndarray) -> tuple[float, float]:
        return self.w / 2 + p[0] * self.s, self.h / 2 - p[1] * self.s

    def path_d(self, vm: VMobject) -> str:
        parts: list[str] = []
        for sub in vm.get_subpaths():
            if len(sub) < 4:
                continue
            x, y = self.px(sub[0])
            parts.append(f"M{_num(x)} {_num(y)}")
            for i in range(0, len(sub) - 3, 4):
                c = [self.px(sub[i + k]) for k in (1, 2, 3)]
                parts.append("C" + " ".join(f"{_num(a)} {_num(b)}" for a, b in c))
        return "".join(parts)

    # ---- nodes
    def vm_nodes(self, vm: VMobject) -> list[dict]:
        sw = float(vm.get_stroke_width())
        so = float(vm.get_stroke_opacity()) if sw > 0 else 0.0
        fo = float(vm.get_fill_opacity())
        if so <= 0.005 and fo <= 0.005:
            return []
        circle = self.as_circle(vm)
        d = "" if circle else self.path_d(vm)
        if not circle and not d:
            return []
        stroke = {"stroke": vm.get_stroke_color().to_hex().lower(), "strokeWidth": _r(sw * 0.01 * self.s)}
        fill = {"fill": vm.get_fill_color().to_hex().lower()}
        def shape(paint: dict) -> dict:
            if circle:
                return {"t": "circle", **circle, "paint": paint}
            return {"t": "path", "d": d, "paint": paint}

        if so > 0.005 and fo > 0.005 and abs(so - fo) > 0.005:  # different opacities: two nodes
            return [shape({**fill, "opacity": _r2(fo)}), shape({**stroke, "opacity": _r2(so)})]
        paint: dict[str, Any] = {}
        if fo > 0.005:
            paint.update(fill)
        if so > 0.005:
            paint.update(stroke)
        op = so if so > 0.005 else fo
        if op < 0.995:
            paint["opacity"] = _r2(op)
        return [shape(paint)]

    def as_circle(self, vm: VMobject) -> dict | None:
        """A whole, round Manim Circle/Dot becomes a `circle` node (a partial Create stays a path)."""
        if not isinstance(vm, Circle) or len(vm.get_subpaths()) != 1:
            return None
        pts = vm.points
        if len(pts) < 16 or np.linalg.norm(pts[0] - pts[-1]) > 1e-6:
            return None
        c = vm.get_center()
        rad = np.linalg.norm(pts[::4] - c, axis=1)
        if rad.max() - rad.min() > 1e-3 * max(rad.max(), 1e-6):
            return None
        cx, cy = self.px(c)
        return {"cx": _r(cx), "cy": _r(cy), "r": _r(float(rad.mean()) * self.s)}

    def text_node(self, t: Text) -> list[dict]:
        glyphs = [m for m in t.family_members_with_points() if isinstance(m, VMobject)]
        if not glyphs:
            return []
        op = max(float(g.get_fill_opacity()) for g in glyphs)
        if op <= 0.005:
            return []
        size = t.font_size / PT_PER_UNIT * self.s
        cx, cy = self.px(t.get_center())
        y = cy + 0.35 * size
        if any(ch in _DESCENDERS for ch in getattr(t, "original_text", t.text)):
            y -= 0.1 * size
        font = (getattr(t, "font", "") or "").lower()
        node: dict[str, Any] = {
            "t": "text", "x": _r(cx), "y": _r(y), "text": getattr(t, "original_text", t.text), "size": _r(size),
            "weight": 700 if str(getattr(t, "weight", "")).upper() == "BOLD" else 400,
            "font": "mono" if "mono" in font else "hand" if "kalam" in font else "sans",
            "color": glyphs[0].get_fill_color().to_hex().lower(), "anchor": "middle",
        }
        if op < 0.995:
            node["opacity"] = _r2(op)
        return [node]

    def nodes_for(self, mobjects: list) -> list[dict]:
        out: list[dict] = []
        skip: set[int] = set()
        texts = [m for m in extract_mobject_family_members(mobjects, use_z_index=True)
                 if isinstance(m, Text) and not isinstance(m, (MarkupText, Paragraph))]
        for t in texts:
            if "\n" not in getattr(t, "original_text", t.text):
                skip.update(id(m) for m in t.get_family())
        for m in extract_mobject_family_members(mobjects, use_z_index=True, only_those_with_points=False):
            if id(m) in skip:
                if isinstance(m, Text) and m in texts:
                    out.extend(self.text_node(m))
                continue
            if isinstance(m, VMobject) and m.has_points():
                out.extend(self.vm_nodes(m))
        return out

    def snapshot(self, scene: Any, count: int) -> None:
        if count <= 0:
            return
        nodes = self.nodes_for(list(scene.mobjects) + list(scene.foreground_mobjects))
        key = json.dumps(nodes, separators=(",", ":"))
        if key != self._last:
            self.frames.append({"t": round(self.n / self.fps, 3), "nodes": nodes})
            self._last = key
        self.n += count


def _r2(v: float) -> float:
    return round(float(v), 2)


def export_clip(scene_cls: type, params: dict | None = None, fps: int = 30,
                box: tuple[int, int] = (1000, 1000)) -> dict:
    """Run `scene_cls(params)` and return a GeometryClip dict (packages/core/src/resolved.ts)."""
    params = dict(params or {})
    w, h = box
    ex = _Exporter(fps, (w, h))
    with tempconfig({
        "frame_rate": fps, "pixel_width": w, "pixel_height": h,
        "frame_height": FRAME_HEIGHT, "frame_width": FRAME_HEIGHT * w / h,
        "progress_bar": "none", "disable_caching": True, "write_to_movie": False,
        "save_last_frame": False, "verbosity": "WARNING",
    }):
        np.random.seed(0)  # Manim's own helpers use np.random; pin it
        scene = scene_cls(renderer=GeometryRenderer(ex), **({"params": params} if _takes_params(scene_cls) else {}))
        ex.scene = scene
        scene.setup()
        scene.construct()
        scene.tear_down()
    return {
        "scene": scene_cls.__name__,
        "params": {k: params[k] for k in sorted(params)},
        "fps": fps,
        "duration": round(ex.n / fps, 3),
        "box": {"w": w, "h": h},
        "frames": ex.frames,
    }


def _takes_params(cls: type) -> bool:
    import inspect
    return "params" in inspect.signature(cls.__init__).parameters


def dumps(clip: dict) -> str:
    return json.dumps(clip, separators=(",", ":"), ensure_ascii=False)
