"""Rasterise DisplayLists (from preview/frames.ts) to PNGs: python render.py lists.json out_prefix

A quick legibility check, not a pixel-exact renderer (Pillow draws text, pycairo draws shapes).
"""
import json
import os
import re
import sys

import cairo
from PIL import Image, ImageDraw, ImageFont

FONTS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fonts")
FILES = {("sans", 400): "Outfit-Regular.ttf", ("sans", 700): "Outfit-Bold.ttf",
         ("mono", 400): "JetBrainsMono-Regular.ttf", ("mono", 700): "JetBrainsMono-Regular.ttf",
         ("hand", 400): "Kalam-Regular.ttf", ("hand", 700): "Kalam-Bold.ttf"}


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def path(ctx, d):
    for m in re.finditer(r"([MLCZHV])([^MLCZHV]*)", d):
        c, nums = m.group(1), [float(x) for x in re.findall(r"-?\d*\.?\d+(?:e[-+]?\d+)?", m.group(2))]
        if c == "M": ctx.move_to(*nums)
        elif c == "L": ctx.line_to(*nums)
        elif c == "C":
            for i in range(0, len(nums), 6):
                ctx.curve_to(*nums[i:i + 6])
        elif c == "H": ctx.line_to(nums[0], ctx.get_current_point()[1])
        elif c == "V": ctx.line_to(ctx.get_current_point()[0], nums[0])
        elif c == "Z": ctx.close_path()


def paint(ctx, p, op):
    o = p.get("opacity", 1) * op
    if p.get("fill", "none") != "none":
        ctx.set_source_rgba(*rgb(p["fill"]), o)
        ctx.fill_preserve()
    if p.get("stroke", "none") != "none":
        ctx.set_source_rgba(*rgb(p["stroke"]), o)
        ctx.set_line_width(p.get("strokeWidth", 1))
        ctx.set_line_cap(cairo.LINE_CAP_ROUND if p.get("lineCap") == "round" else cairo.LINE_CAP_BUTT)
        ctx.set_dash(p.get("dash", []))
        ctx.stroke()
    ctx.new_path()


def walk(nodes, op=1.0, tx=0, ty=0):
    for n in nodes:
        if n["t"] == "group":
            a, b = n.get("translate", [0, 0])
            yield from walk(n["children"], op * n.get("opacity", 1), tx + a, ty + b)
        else:
            yield n, op, tx, ty


def render(dl, out):
    W, H = dl["width"], dl["height"]
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    ctx = cairo.Context(surf)
    ctx.set_source_rgb(*rgb(dl["background"]))
    ctx.paint()
    texts = []
    for n, op, tx, ty in walk(dl["nodes"]):
        ctx.save()
        ctx.translate(tx, ty)
        if n["t"] == "path":
            path(ctx, n["d"])
            paint(ctx, n["paint"], op)
        elif n["t"] == "circle":
            ctx.arc(n["cx"], n["cy"], n["r"], 0, 6.2832)
            paint(ctx, n["paint"], op)
        elif n["t"] == "text":
            texts.append((n, op, tx, ty))
        ctx.restore()
    surf.flush()
    img = Image.frombuffer("RGBA", (W, H), bytes(surf.get_data()), "raw", "BGRA", 0, 1).convert("RGB")
    dr = ImageDraw.Draw(img, "RGBA")
    for n, op, tx, ty in texts:
        f = ImageFont.truetype(os.path.join(FONTS, FILES[(n["font"], n["weight"])]), max(int(n["size"]), 1))
        o = int(255 * op * n.get("opacity", 1))
        dr.text((n["x"] + tx, n["y"] + ty), n["text"], font=f,
                fill=(*[int(c * 255) for c in rgb(n["color"])], o),
                anchor="ms" if n["anchor"] == "middle" else "ls")
    img.save(out)


if __name__ == "__main__":
    for i, dl in enumerate(json.load(open(sys.argv[1]))):
        render(dl, f"{sys.argv[2]}_{i}.png")
