// Pure SVG path length for M L H V C Q Z (absolute + relative), the commands rough.js emits.
const STEPS = 32;

function tokens(d: string): (string | number)[] {
  const out: (string | number)[] = [];
  const re = /([MmLlHhVvCcQqZz])|(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gi;
  for (const m of d.matchAll(re)) out.push(m[1] ?? Number(m[2]));
  return out;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

export function pathLength(d: string): number {
  const t = tokens(d);
  let i = 0, len = 0;
  let x = 0, y = 0, sx = 0, sy = 0;
  let cmd = "";
  const num = () => {
    const v = t[i++];
    return typeof v === "number" ? v : 0;
  };
  while (i < t.length) {
    if (typeof t[i] === "string") cmd = t[i++] as string;
    else if (cmd === "M") cmd = "L"; // implicit lineto after moveto
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case "M": { x = ox + num(); y = oy + num(); sx = x; sy = y; break; }
      case "L": { const nx = ox + num(), ny = oy + num(); len += dist(x, y, nx, ny); x = nx; y = ny; break; }
      case "H": { const nx = ox + num(); len += Math.abs(nx - x); x = nx; break; }
      case "V": { const ny = oy + num(); len += Math.abs(ny - y); y = ny; break; }
      case "C": {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num(), nx = ox + num(), ny = oy + num();
        let px = x, py = y;
        for (let s = 1; s <= STEPS; s++) {
          const u = s / STEPS, v = 1 - u;
          const qx = v * v * v * x + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * nx;
          const qy = v * v * v * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * ny;
          len += dist(px, py, qx, qy); px = qx; py = qy;
        }
        x = nx; y = ny; break;
      }
      case "Q": {
        const x1 = ox + num(), y1 = oy + num(), nx = ox + num(), ny = oy + num();
        let px = x, py = y;
        for (let s = 1; s <= STEPS; s++) {
          const u = s / STEPS, v = 1 - u;
          const qx = v * v * x + 2 * v * u * x1 + u * u * nx;
          const qy = v * v * y + 2 * v * u * y1 + u * u * ny;
          len += dist(px, py, qx, qy); px = qx; py = qy;
        }
        x = nx; y = ny; break;
      }
      case "Z": { len += dist(x, y, sx, sy); x = sx; y = sy; break; }
      default: i++; // unsupported command: skip a token to guarantee progress
    }
  }
  return len;
}
