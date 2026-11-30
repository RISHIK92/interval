"""python -m interval_manim export HashRing --params '{"nodes":5,"keys":12}' --out clip.json"""
import argparse
import json
import os
import sys

from .export import dumps, export_clip
from .scenes import SCENES


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="interval_manim")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ex = sub.add_parser("export", help="export a scene as GeometryClip JSON")
    ex.add_argument("scene", choices=sorted(SCENES))
    ex.add_argument("--params", default="{}")
    ex.add_argument("--fps", type=int, default=30)
    ex.add_argument("--box", default="1000x1000", help="WxH in px")
    ex.add_argument("--out", default="-")
    a = ap.parse_args(argv)
    w, h = (int(v) for v in a.box.lower().split("x"))
    clip = export_clip(SCENES[a.scene], json.loads(a.params), fps=a.fps, box=(w, h))
    text = dumps(clip)
    if a.out == "-":
        sys.stdout.write(text + "\n")
    else:
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        print(f"{a.out}: {len(clip['frames'])} keyframes, {clip['duration']}s, {len(text.encode())} bytes",
              file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
