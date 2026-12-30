// Drawing only: reads the game's state, never changes it.
// Every color is a theme token read off the page, so both themes draw alike.
import type { Gate, State } from "./game";

const TOKENS = {
  fg1: "--fg-1",
  fg2: "--fg-2",
  fg3: "--fg-3",
  bg: "--bg-2",
  line: "--line-2",
  warn: "--warn",
  danger: "--danger",
  wire: "--wire-accent",
  far: "--wire-dim",
  hot: "--wire-hot",
};

export type Look = Record<keyof typeof TOKENS, string> & {
  /** The canvas font of the question marks, as the stylesheet sets it on the element. */
  font: string;
};

export type Spark = { x: number; y: number; vx: number; vy: number; life: number; hot: boolean };

/** Drawing-only state: the clock, the first mate's turn, how far the dust has drifted, sparks and the hit jolt. */
export type Fx = { t: number; turn: number; dist: number; sparks: Spark[]; jolt: number };

type Ctx = CanvasRenderingContext2D;

/** The theme's colors and the element's own font. Read again when the theme changes. */
export function readLook(el: Element): Look {
  const cs = getComputedStyle(el);
  const color = (token: string) => cs.getPropertyValue(token).trim() || cs.color;
  return {
    fg1: color(TOKENS.fg1),
    fg2: color(TOKENS.fg2),
    fg3: color(TOKENS.fg3),
    bg: color(TOKENS.bg),
    line: color(TOKENS.line),
    warn: color(TOKENS.warn),
    danger: color(TOKENS.danger),
    wire: color(TOKENS.wire),
    far: color(TOKENS.far),
    hot: color(TOKENS.hot),
    font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rgbOf(c: string): [number, number, number] {
  if (c[0] === "#") {
    const n = parseInt(c.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = c.match(/[\d.]+/g) ?? [];
  return [Number(m[0] ?? 0), Number(m[1] ?? 0), Number(m[2] ?? 0)];
}

function mixed(a: string, b: string, t: number): [number, number, number] {
  const A = rgbOf(a);
  const B = rgbOf(b);
  return [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t)) as [number, number, number];
}

function mix(a: string, b: string, t: number): string {
  return `rgb(${mixed(a, b, t).join(",")})`;
}

// The first mate: a tesseract's 16 corners and 32 edges, turned in 4D and flattened.
const TV: number[][] = [];
const TE: [number, number][] = [];
for (let i = 0; i < 16; i++) TV.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
for (let a = 0; a < 16; a++) {
  for (let b = a + 1; b < 16; b++) {
    const x = a ^ b;
    if ((x & (x - 1)) === 0) TE.push([a, b]);
  }
}

// heat 0 is the calm ice cyan; 1 is the ember it runs at while working. look is where the eyes point, -1 up to 1 down.
function drawMate(ctx: Ctx, C: Look, x: number, y: number, R: number, turn: number, heat: number, look: number, shut: boolean) {
  const ca = Math.cos(turn);
  const sa = Math.sin(turn);
  const cb = Math.cos(turn * 0.7 + 0.9);
  const sb = Math.sin(turn * 0.7 + 0.9);
  const P: [number, number, number][] = [];
  for (const v of TV) {
    const x1 = v[0] * ca - v[3] * sa;
    const w1 = v[0] * sa + v[3] * ca;
    const y1 = v[1] * cb - v[2] * sb;
    const z1 = v[1] * sb + v[2] * cb;
    const k4 = 2.6 / (2.6 - w1 * 0.55);
    const k3 = 3.4 / (3.4 - z1 * k4 * 0.5);
    P.push([x + x1 * k4 * k3 * R * 0.5, y + y1 * k4 * k3 * R * 0.5, w1]);
  }
  const near = mix(C.wire, C.hot, heat);
  const far = mix(C.far, C.hot, heat * 0.6);
  // The halo fades to its own color, clear: fading to black would smudge a light field.
  const glow = mixed(C.wire, C.hot, heat).join(",");
  const halo = ctx.createRadialGradient(x, y, 0, x, y, R * 1.9);
  halo.addColorStop(0, `rgba(${glow},${0.16 + heat * 0.14})`);
  halo.addColorStop(1, `rgba(${glow},0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
  ctx.lineWidth = 1;
  for (const [a, b] of TE) {
    const p = P[a];
    const q = P[b];
    const m = clamp(0.5 + (p[2] + q[2]) * 0.35, 0, 1);
    ctx.strokeStyle = mix(far, near, m);
    ctx.globalAlpha = 0.5 + 0.45 * m;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = near;
  for (const p of P) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], 0.9, 0, 6.3);
    ctx.fill();
  }
  // Two soft eyes in the inner cell.
  ctx.fillStyle = C.fg1;
  ctx.strokeStyle = C.fg1;
  ctx.lineWidth = 1.2;
  for (const side of [-1, 1]) {
    const ex = x + side * R * 0.25 + 1;
    const ey = y + look * 2;
    ctx.beginPath();
    if (shut) {
      ctx.moveTo(ex - 2, ey);
      ctx.lineTo(ex + 2, ey);
      ctx.stroke();
    } else {
      ctx.arc(ex, ey, R * 0.13, 0, 6.3);
      ctx.fill();
    }
  }
}

// A crewmate: the plain tetrahedron, turning.
function drawCrew(ctx: Ctx, C: Look, x: number, y: number, R: number, turn: number) {
  const V = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ];
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const P = V.map((v) => {
    const x1 = v[0] * c - v[2] * s;
    const z1 = v[0] * s + v[2] * c;
    const y1 = v[1] * 0.94 - z1 * 0.34;
    return [x + x1 * R * 0.62, y + y1 * R * 0.62];
  });
  ctx.strokeStyle = C.wire;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      ctx.moveTo(P[i][0], P[i][1]);
      ctx.lineTo(P[j][0], P[j][1]);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

type Mark = "lines" | "<" | ">" | "+";

// A stack of change cards filling y0..y1. The card at the gap end is the cap, drawn in `tone`.
// mark: "lines" is a diff, "<" and ">" are conflict markers, "+" is scope still arriving.
function drawStack(ctx: Ctx, C: Look, x: number, w: number, y0: number, y1: number, capAtFoot: boolean, tone: string, mark: Mark, dashed = false) {
  if (y1 - y0 < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 8, y0, w + 16, y1 - y0);
  ctx.clip();
  const h = 13;
  const pitch = 16;
  const n = Math.ceil((y1 - y0) / pitch);
  for (let i = 0; i < n; i++) {
    const y = capAtFoot ? y1 - h - i * pitch : y0 + i * pitch;
    const cap = i === 0;
    const inset = cap ? 0 : ((i * 7) % 3) * 2;
    box(ctx, x + inset + 0.5, y + 0.5, w - inset * 2 - 1, h - 1, 3);
    ctx.fillStyle = C.bg;
    ctx.fill();
    ctx.setLineDash(dashed ? [3, 3] : []);
    ctx.strokeStyle = cap ? tone : C.fg3;
    ctx.globalAlpha = cap ? 1 : 0.7;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = cap ? 0.95 : 0.45;
    ctx.beginPath();
    const lx = x + inset + 6;
    const ly = y + 6.5;
    if (cap && (mark === "<" || mark === ">")) {
      const d = mark === "<" ? 1 : -1;
      for (let k = 0; k < 5; k++) {
        const cx = x + 7 + k * 6;
        ctx.moveTo(cx + 1.5 * d, ly - 3);
        ctx.lineTo(cx - 1.5 * d, ly);
        ctx.lineTo(cx + 1.5 * d, ly + 3);
      }
    } else if (cap && mark === "+") {
      ctx.moveTo(x + w / 2 - 3, ly);
      ctx.lineTo(x + w / 2 + 3, ly);
      ctx.moveTo(x + w / 2, ly - 3);
      ctx.lineTo(x + w / 2, ly + 3);
    } else {
      ctx.moveTo(lx, ly - 2);
      ctx.lineTo(lx + 10 + ((i * 5) % 4) * 4, ly - 2);
      ctx.moveTo(lx, ly + 2);
      ctx.lineTo(lx + 6 + ((i * 3) % 4) * 3, ly + 2);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawGate(ctx: Ctx, C: Look, g: Gate, H: number) {
  const { x, w } = g;
  if (g.kind === "conflict") {
    const top = g.c - g.gap - 4;
    const foot = g.c + g.gap + 4;
    drawStack(ctx, C, x, w, 0, top, true, C.danger, "<");
    drawStack(ctx, C, x, w, foot, H, false, C.danger, ">");
    // The ======= between the two sides.
    box(ctx, x - 6 + 0.5, g.c - 4 + 0.5, w + 11, 7, 2);
    ctx.fillStyle = C.bg;
    ctx.fill();
    ctx.strokeStyle = C.danger;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1, g.c - 1.5);
    ctx.lineTo(x + w + 1, g.c - 1.5);
    ctx.moveTo(x - 1, g.c + 1.5);
    ctx.lineTo(x + w + 1, g.c + 1.5);
    ctx.stroke();
    return;
  }
  const top = g.c - g.gap / 2;
  const foot = g.c + g.gap / 2;
  if (g.kind === "spec") {
    // Fog until it is close: a dashed column of question marks, then the real gap.
    if (g.seen < 1) {
      ctx.globalAlpha = 1 - g.seen;
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = C.fg3;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, 0.5, w - 1, H - 1);
      ctx.setLineDash([]);
      ctx.fillStyle = C.fg2;
      ctx.font = C.font;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let y = 22; y < H - 8; y += 38) ctx.fillText("?", x + w / 2, y);
      ctx.globalAlpha = 1;
    }
    if (g.seen > 0) {
      ctx.globalAlpha = g.seen;
      drawStack(ctx, C, x, w, 0, top, true, C.fg2, "lines", true);
      drawStack(ctx, C, x, w, foot, H, false, C.fg2, "lines", true);
      ctx.globalAlpha = 1;
    }
    return;
  }
  if (g.kind === "creep" && g.from !== undefined) {
    // The agreed stack, then the scope still arriving into the gap.
    const t0 = g.c - g.from / 2;
    const f0 = g.c + g.from / 2;
    drawStack(ctx, C, x, w, 0, t0, true, C.fg3, "lines");
    drawStack(ctx, C, x, w, f0, H, false, C.fg3, "lines");
    drawStack(ctx, C, x, w, t0, top, true, C.warn, "+", true);
    drawStack(ctx, C, x, w, foot, f0, false, C.warn, "+", true);
    return;
  }
  drawStack(ctx, C, x, w, 0, top, true, C.fg1, "lines");
  drawStack(ctx, C, x, w, foot, H, false, C.fg1, "lines");
}

function drawBug(ctx: Ctx, C: Look, x: number, y: number, t: number) {
  ctx.strokeStyle = C.warn;
  ctx.fillStyle = C.bg;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const w = Math.sin(t * 9 + i * 2) * 1.5;
    ctx.moveTo(x + i * 3, y - 3);
    ctx.lineTo(x + i * 5 + w, y - 8);
    ctx.moveTo(x + i * 3, y + 3);
    ctx.lineTo(x + i * 5 - w, y + 8);
  }
  ctx.moveTo(x - 7, y - 1);
  ctx.lineTo(x - 11, y - 4);
  ctx.moveTo(x - 7, y + 1);
  ctx.lineTo(x - 11, y + 4);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x + 1, y, 6, 4.5, 0, 0, 6.3);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x - 6, y, 2.4, 0, 6.3);
  ctx.fill();
  ctx.stroke();
}

/** One whole frame of the field. */
export function drawFrame(ctx: Ctx, C: Look, s: State, fx: Fx) {
  const { W, H, mate: m } = s;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.fg3;
  for (let i = 0; i < 18; i++) {
    const deep = i % 2 ? 0.55 : 0.3;
    const dx = (i * 97.3 + 31) % (W + 12);
    const dy = ((i * 53.7 + 17) % (H - 12)) + 6;
    const size = deep > 0.5 ? 1.5 : 1;
    ctx.globalAlpha = deep * 0.7;
    ctx.fillRect(((((dx - fx.dist * deep) % (W + 12)) + W + 12) % (W + 12)) - 6, dy, size, size);
  }
  ctx.globalAlpha = 1;
  for (const g of s.gates) drawGate(ctx, C, g, H);
  for (const c of s.crew) drawCrew(ctx, C, c.x, c.y, c.r + 3, fx.t * 1.4);
  for (const b of s.bugs) drawBug(ctx, C, b.x, b.y, fx.t);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, H - 0.5);
  ctx.lineTo(W, H - 0.5);
  ctx.stroke();
  for (const p of fx.sparks) {
    ctx.globalAlpha = clamp(p.life * 2, 0, 1);
    ctx.strokeStyle = p.hot ? C.hot : C.wire;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const jx = fx.jolt > 0 ? Math.sin(fx.t * 70) * 2.5 * fx.jolt : 0;
  for (let i = 0; i < m.shields; i++) {
    const a = fx.t * 2.2 + i * 3.14;
    drawCrew(ctx, C, m.x + Math.cos(a) * 21, m.y + Math.sin(a) * 9, 8, fx.t * 2 + i);
  }
  if (m.inv > 0) {
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = C.wire;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 17, 0, 6.3);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // The drawing is wider than the body the rules test, so it rests on the floor instead of sinking into it.
  drawMate(ctx, C, m.x + jx, Math.min(m.y, H - 13), 15, fx.turn, m.heat, clamp(m.vy / 380, -1, 1), s.phase === "over");
}
