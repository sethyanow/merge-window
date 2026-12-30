// Rules only: no DOM, no clock and no randomness of its own.
// Units are CSS pixels and seconds; y grows downward.

export const MODES = ["gentle", "standard", "sharp"] as const;
export type Mode = (typeof MODES)[number];

/** The mode the panel opens on the first time. */
export const START_MODE: Mode = "standard";
export const FIELD_HEIGHT = 340;

// A mode sets the feel. Lift is how far one flap rises; float is how long it takes to get there.
const FEEL: Record<Mode, { gap: number; speed: number; lift: number; float: number }> = {
  gentle: { gap: 124, speed: 90, lift: 46, float: 0.32 },
  standard: { gap: 108, speed: 105, lift: 50, float: 0.3 },
  sharp: { gap: 96, speed: 125, lift: 52, float: 0.26 },
};

export type Tuning = {
  gap: number;
  speed: number;
  /** Upward speed a flap gives. */
  flap: number;
  gravity: number;
  height: number;
  crew: boolean;
  /** Speed rises 5% every 10 gates. */
  ramp: boolean;
  kinds: { conflict: boolean; bug: boolean; spec: boolean; creep: boolean };
};

/** Everything but the feel is the same in every mode. */
export function tuningOf(mode: Mode): Tuning {
  const f = FEEL[mode];
  return {
    gap: f.gap,
    speed: f.speed,
    flap: (2 * f.lift) / f.float,
    gravity: (2 * f.lift) / (f.float * f.float),
    height: FIELD_HEIGHT,
    crew: true,
    ramp: true,
    kinds: { conflict: true, bug: true, spec: true, creep: true },
  };
}

const GATE_W = 40;
const SPACING = 150;
const MATE_R = 9;
const MATE_X = 62;
const EDGE = 18;
const MAX_FALL = 520;
// Gates cleared before a kind may first appear.
const UNLOCK = { stack: 0, conflict: 2, bug: 3, creep: 5, spec: 7 };

export type GateKind = "stack" | "conflict" | "creep" | "spec";
export type Cause = GateKind | "bug" | "floor";
export type GameEvent = "flap" | "score" | "release" | "crew" | "saved" | "over";

export type Gate = {
  kind: GateKind;
  x: number;
  w: number;
  /** The centre of the opening, or of the divider in a conflict. */
  c: number;
  n: number;
  /** The opening's height. A conflict has one this tall on each side of its divider. */
  gap: number;
  passed: boolean;
  /** 0 while an unclear spec hides its gap, 1 once it shows. */
  seen: number;
  /** Scope creep narrows the gap from `from` to `to`. */
  from?: number;
  to?: number;
  /** In the autopilot's look ahead, a gap it cannot see yet touches nothing. */
  ghost?: boolean;
};
export type Bug = { x: number; y0: number; y: number; ph: number; r: number; id: number; hit?: boolean };
export type Crew = { x: number; y: number; r: number; taken?: boolean };
export type Mate = {
  x: number;
  y: number;
  vy: number;
  /** 1 on a flap, cooling to 0. */
  heat: number;
  /** Seconds of safety left after a crewmate took a hit. */
  inv: number;
  /** Crewmates carried. */
  shields: number;
};

export type State = {
  W: number;
  H: number;
  phase: "ready" | "play" | "over";
  t: number;
  score: number;
  speed: number;
  cause: Cause | null;
  /** The number of the bug that ended the run. */
  causeId: number | null;
  made: number;
  lastC: number;
  sinceCrew: number;
  /** The autopilot's last target, kept while the next gap is hidden. */
  hold: number;
  mate: Mate;
  gates: Gate[];
  bugs: Bug[];
  crew: Crew[];
  /** What happened since the caller last emptied it. */
  events: GameEvent[];
};

export type Game = {
  s: State;
  /** Back to the ready state, at a new field width when one is given. */
  reset: (W?: number) => void;
  step: (dt: number) => void;
  flap: () => void;
  /** Whether the autopilot would flap before the next step. */
  botWantsFlap: () => boolean;
};

type Rect = [x: number, y: number, w: number, h: number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// The solid boxes of one gate.
function gateRects(g: Gate, H: number): Rect[] {
  if (g.kind === "conflict") {
    const a = g.gap + 4;
    return [
      [g.x, 0, g.w, g.c - a],
      [g.x - 6, g.c - 4, g.w + 12, 8],
      [g.x, g.c + a, g.w, H - g.c - a],
    ];
  }
  const h = g.gap / 2;
  return [
    [g.x, 0, g.w, g.c - h],
    [g.x, g.c + h, g.w, H - g.c - h],
  ];
}

function touches(m: Mate, r: Rect): boolean {
  const nx = clamp(m.x, r[0], r[0] + r[2]);
  const ny = clamp(m.y, r[1], r[1] + r[3]);
  const dx = m.x - nx;
  const dy = m.y - ny;
  return dx * dx + dy * dy < MATE_R * MATE_R;
}

function ready(cfg: Tuning, W: number): Omit<State, "events"> {
  const H = cfg.height;
  return {
    W,
    H,
    phase: "ready",
    t: 0,
    score: 0,
    speed: cfg.speed,
    cause: null,
    causeId: null,
    made: 0,
    lastC: H / 2,
    sinceCrew: 3,
    hold: 0,
    mate: { x: MATE_X, y: H * 0.45, vy: 0, heat: 0, inv: 0, shields: 0 },
    gates: [],
    bugs: [],
    crew: [],
  };
}

function build(cfg: Tuning, rng: () => number, from?: State) {
  const s: State = from ?? { ...ready(cfg, 244), events: [] };

  function reset(W?: number) {
    Object.assign(s, ready(cfg, W || s.W));
  }

  function pickKind(n: number): GateKind {
    const pool: GateKind[] = ["stack", "stack"];
    for (const k of ["conflict", "creep", "spec"] as const) if (cfg.kinds[k] && n >= UNLOCK[k]) pool.push(k);
    return pool[Math.floor(rng() * pool.length)];
  }

  function spawn(x: number) {
    const n = s.made++;
    const kind = pickKind(n);
    const gap = cfg.gap;
    // No opening is ever tighter than one flap's lift plus room for the first mate.
    const tight = (cfg.flap * cfg.flap) / (2 * cfg.gravity) + 30;
    const side = Math.max(gap * 0.78, tight);
    const wide = gap * 1.45;
    // The whole opening a gate needs: both sides of a conflict, a creeping gap at its widest.
    const span = kind === "conflict" ? side * 2 + 8 : kind === "creep" ? wide : gap;
    let lo = EDGE + span / 2;
    let hi = s.H - EDGE - span / 2;
    if (lo > hi) lo = hi = s.H / 2;
    // An unclear spec hides its gap, so it stays near the last one.
    // The faster the run, the less the next gap may move.
    const reach = ((kind === "spec" ? 56 : 120) * cfg.speed) / s.speed;
    const c = clamp(s.lastC + (rng() * 2 - 1) * reach, lo, hi);
    const g: Gate = {
      kind,
      x,
      w: GATE_W,
      c,
      n,
      gap: kind === "conflict" ? side : kind === "creep" ? wide : gap,
      passed: false,
      seen: kind === "spec" ? 0 : 1,
    };
    if (kind === "creep") {
      g.from = wide;
      g.to = Math.max(gap * 0.85, tight);
    }
    if (cfg.kinds.bug && n >= UNLOCK.bug && s.gates.length && rng() < 0.4) {
      s.bugs.push({
        x: x - (SPACING - GATE_W) / 2,
        y0: (s.lastC + c) / 2,
        y: 0,
        ph: rng() * 6.28,
        r: 7,
        id: 100 + Math.floor(rng() * 900),
      });
    }
    if (cfg.crew && s.mate.shields < 2 && s.sinceCrew >= 6 && kind !== "conflict") {
      s.crew.push({ x: x + GATE_W / 2, y: c, r: 8 });
      s.sinceCrew = 0;
    } else s.sinceCrew++;
    s.gates.push(g);
    s.lastC = c;
  }

  /** A hit. A carried crewmate takes it; otherwise the run is over. Answers whether it ended the run. */
  function strike(cause: Cause, id?: number): boolean {
    const m = s.mate;
    if (m.inv > 0 || s.phase !== "play") return false;
    if (m.shields > 0) {
      m.shields--;
      m.inv = 1.3;
      s.events.push("saved");
      return false;
    }
    s.phase = "over";
    s.cause = cause;
    s.causeId = id ?? null;
    s.events.push("over");
    return true;
  }

  function flap() {
    if (s.phase === "ready") s.phase = "play";
    if (s.phase !== "play") return;
    s.mate.vy = -cfg.flap;
    s.mate.heat = 1;
    s.events.push("flap");
  }

  function step(dt: number) {
    if (s.phase !== "play") return;
    const m = s.mate;
    s.t += dt;
    m.vy = Math.min(m.vy + cfg.gravity * dt, MAX_FALL);
    m.y += m.vy * dt;
    m.heat = Math.max(0, m.heat - dt * 1.7);
    if (m.inv > 0) m.inv -= dt;
    if (m.y < MATE_R) {
      m.y = MATE_R;
      if (m.vy < 0) m.vy = 0;
    }
    if (m.y > s.H - MATE_R) {
      const ended = strike("floor");
      m.y = s.H - MATE_R;
      if (ended) return;
      // A crewmate took it, or its safety still holds: bounce.
      m.vy = -cfg.flap;
    }
    const dx = s.speed * dt;
    const last = s.gates[s.gates.length - 1];
    if (!last || last.x <= s.W + GATE_W - SPACING) spawn(last ? last.x + SPACING : s.W + 50);
    for (const g of s.gates) {
      g.x -= dx;
      const ahead = g.x - (m.x + MATE_R);
      if (g.kind === "creep" && g.from !== undefined && g.to !== undefined) {
        g.gap = g.to + (g.from - g.to) * clamp(ahead / 170, 0, 1);
      }
      if (g.kind === "spec" && !g.ghost && ahead < s.speed * 0.92 && g.seen < 1) g.seen = Math.min(1, g.seen + dt / 0.16);
      if (!g.passed && g.x + g.w < m.x - MATE_R) {
        g.passed = true;
        s.score++;
        s.events.push("score");
        if (cfg.ramp && s.score % 10 === 0) {
          s.speed = Math.min(cfg.speed * 1.4, s.speed * 1.05);
          s.events.push("release");
        }
      }
      if (!g.passed && !g.ghost && gateRects(g, s.H).some((r) => touches(m, r))) strike(g.kind);
    }
    for (const b of s.bugs) {
      b.x -= dx;
      b.y = b.y0 + 30 * Math.sin(b.ph + s.t * 2.6);
      const bx = m.x - b.x;
      const by = m.y - b.y;
      const br = b.r + MATE_R - 2;
      if (!b.hit && bx * bx + by * by < br * br) {
        b.hit = m.inv <= 0;
        strike("bug", b.id);
      }
    }
    for (const c of s.crew) {
      c.x -= dx;
      const cx = m.x - c.x;
      const cy = m.y - c.y;
      const cr = c.r + MATE_R + 3;
      if (!c.taken && cx * cx + cy * cy < cr * cr) {
        c.taken = true;
        m.shields++;
        s.events.push("crew");
      }
    }
    s.gates = s.gates.filter((q) => q.x + q.w > -30);
    s.bugs = s.bugs.filter((q) => q.x > -20 && !q.hit);
    s.crew = s.crew.filter((q) => q.x > -20 && !q.taken);
  }

  // The autopilot sees only what a player sees: a spec's gap stays unknown until it shows.
  function aim(): number {
    for (const g of s.gates) {
      if (g.passed) continue;
      if (g.seen < 1) break;
      s.hold = g.kind === "conflict" ? g.c + (s.mate.y < g.c ? -1 : 1) * (g.gap / 2 + 4) : g.c;
      return s.hold;
    }
    return s.hold || s.H / 2;
  }

  // Flap at the foot of a band one flap tall, centred on the target.
  function below(offset: number): boolean {
    return s.mate.y > aim() + offset + (cfg.flap * cfg.flap) / (4 * cfg.gravity) - 3;
  }

  // How long a choice survives when played forward: flap now or not, then hold a line above, on or below the gap.
  function rollout(first: boolean, offset: number): number {
    const copy = JSON.parse(JSON.stringify(s)) as State;
    copy.events = [];
    copy.mate.shields = 0;
    for (const g of copy.gates) g.ghost = g.seen < 1;
    const sim = build(cfg, () => 0.5, copy);
    if (first) sim.flap();
    let n = 0;
    for (; n < 54 && copy.phase === "play"; n++) {
      sim.step(1 / 60);
      if (sim.below(offset)) sim.flap();
    }
    return n - Math.abs(offset) / 100;
  }

  function botWantsFlap(): boolean {
    let best = -1;
    let want = false;
    for (const offset of [0, -38, 38]) {
      // Evenly matched, the steady choice wins: flap only at the foot of the band.
      const steady = below(offset);
      [steady, !steady].forEach((first, i) => {
        const n = rollout(first, offset) - i / 2;
        if (n > best) {
          best = n;
          want = first;
        }
      });
    }
    return want;
  }

  return { s, reset, step, flap, below, botWantsFlap };
}

/** A game at one tuning. It draws every random choice from `rng`, which answers in [0, 1). */
export function createGame(cfg: Tuning, rng: () => number): Game {
  return build(cfg, rng);
}
