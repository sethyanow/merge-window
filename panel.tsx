import type { PanelProps } from "@infinitary/contracts";
import { Button, KeyCap, focusWithRing } from "@infinitary/ui";
import { useEffect, useRef, useState } from "react";
import { drawFrame, readLook, type Fx } from "./draw";
import { createGame, FIELD_HEIGHT, MODES, START_MODE, tuningOf, type Mode, type State } from "./game";
import styles from "./panel.css";

const WORDS: Record<Mode, string> = { gentle: "Gentle", standard: "Standard", sharp: "Sharp" };

type Bests = Record<Mode, number>;
const NO_BESTS: Bests = { gentle: 0, standard: 0, sharp: 0 };

type Plate = { title: string; sub: string; high: boolean };
const READY = { title: "Space or click to fly", sub: "Each gap you clear merges a change." };

/** What the panel draws around the field. */
type View = {
  mode: Mode;
  bests: Bests;
  score: number;
  /** The autopilot is flying now. */
  auto: boolean;
  /** The captain took this run over from the autopilot. */
  assisted: boolean;
  plate: Plate | null;
  toast: string;
};
const FIRST: View = { mode: START_MODE, bests: NO_BESTS, score: 0, auto: false, assisted: false, plate: { ...READY, high: false }, toast: "" };

type Keep = (key: "mode" | "best", value: Mode | Bests) => void;
type Session = ReturnType<typeof createSession>;

function endLine(s: State): string {
  switch (s.cause) {
    case "stack":
      return "Walked into a stack of changes.";
    case "conflict":
      return "Caught in a merge conflict.";
    case "spec":
      return "The spec was unclear.";
    case "creep":
      return "The scope crept.";
    case "bug":
      return `Bug #${s.causeId} got through.`;
    default:
      return "Ran aground.";
  }
}

/** One field's game: the loop, the keys, the modes, the best scores and the autopilot. */
function createSession(field: HTMLElement, canvas: HTMLCanvasElement, show: (view: View) => void, keep: Keep) {
  const ctx = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const fx: Fx = { t: 0, turn: 0.6, dist: 0, sparks: [], jolt: 0 };
  let mode = START_MODE;
  let bests = NO_BESTS;
  let game = createGame(tuningOf(mode), Math.random);
  let look = readLook(canvas);
  let dpr = 1;
  let paused = false;
  // Whether the autopilot is flying now, and whether it flew any of this run.
  let auto = false;
  let helped = false;
  let plate: Plate | null = null;
  let toast = "";
  let toastUntil = 0;
  let overAt = 0;
  let raf = 0;
  let last = 0;

  function publish() {
    const s = game.s;
    show({ mode, bests, score: s.score, auto, assisted: helped && !auto && s.phase === "play", plate, toast });
  }
  function say(title: string, sub: string) {
    // The plate takes the half of the field the first mate is not in.
    plate = { title, sub, high: game.s.mate.y > game.s.H / 2 };
  }
  function tell(words: string) {
    toast = words;
    toastUntil = fx.t + 1.8;
  }
  function draw() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFrame(ctx, look, game.s, fx);
  }
  function fit() {
    dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth || game.s.W;
    game.s.W = W;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(FIELD_HEIGHT * dpr);
    draw();
  }
  function relook() {
    look = readLook(canvas);
    draw();
  }

  /** A score counts for the mode it was played in, unless the autopilot flew any of the run. */
  function earn(score: number): boolean {
    if (helped || score <= bests[mode]) return false;
    bests = { ...bests, [mode]: score };
    keep("best", bests);
    return true;
  }
  /** A run still in play ends here, and its score counts. */
  function settle() {
    if (game.s.phase === "play") earn(game.s.score);
  }
  function anew() {
    game.reset();
    fx.dist = 0;
    fx.jolt = 0;
    fx.sparks = [];
    paused = auto = helped = false;
    toast = "";
    toastUntil = 0;
  }
  function ready() {
    anew();
    say(READY.title, READY.sub);
    publish();
    draw();
  }
  function enter(next: Mode) {
    const W = game.s.W;
    settle();
    mode = next;
    game = createGame(tuningOf(next), Math.random);
    game.s.W = W;
    ready();
  }

  function burst(hot: boolean) {
    if (still.matches) return;
    const { x, y } = game.s.mate;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.28;
      const v = 60 + Math.random() * 80;
      fx.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, hot });
    }
  }
  function end() {
    const s = game.s;
    const before = bests[mode];
    let merged = `Merged ${s.score}.`;
    if (auto) merged = `Merged ${s.score} on autopilot.`;
    else if (helped) merged = `Merged ${s.score} with the autopilot's help.`;
    else if (earn(s.score)) merged += " New best.";
    else if (before) merged += ` Best ${before}.`;
    auto = false;
    overAt = performance.now();
    fx.jolt = still.matches ? 0 : 1;
    say(endLine(s), `${merged} Space or click to go again.`);
  }
  function hear() {
    const s = game.s;
    let news = false;
    for (const event of s.events.splice(0)) {
      if (event === "flap") continue;
      news = true;
      if (event === "release") {
        tell(`Shipped v${(s.score / 100).toFixed(1)}`);
        burst(false);
      } else if (event === "crew") tell("Crewmate aboard");
      else if (event === "saved") {
        tell("A crewmate took that one");
        burst(true);
      } else if (event === "over") end();
    }
    if (news) publish();
  }

  // The loop runs only during a run or while an effect finishes.
  function running() {
    return (game.s.phase === "play" && !paused) || fx.jolt > 0 || fx.sparks.length > 0 || fx.t < toastUntil;
  }
  function frame(now: number) {
    const s = game.s;
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.034);
    last = now;
    if (s.phase === "play" && !paused) {
      if (auto && game.botWantsFlap()) game.flap();
      game.step(dt);
      // Reduced motion holds the dust still.
      if (!still.matches) fx.dist += s.speed * dt;
    }
    fx.t += dt;
    fx.turn += dt * (0.5 + s.mate.heat * 5);
    fx.jolt = Math.max(0, fx.jolt - dt * 2.4);
    fx.sparks = fx.sparks.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      return p.life > 0;
    });
    hear();
    if (toastUntil && fx.t >= toastUntil) {
      toast = "";
      toastUntil = 0;
      publish();
    }
    draw();
    raf = running() ? requestAnimationFrame(frame) : 0;
  }
  function kick() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function resume() {
    paused = false;
    plate = null;
    publish();
    kick();
  }
  function pause() {
    if (game.s.phase !== "play" || paused) return;
    paused = true;
    if (auto) say("Autopilot paused", "P carries on. Space or click takes over.");
    else say("Paused", "Space or click to carry on.");
    publish();
  }
  /** A click or a flap key on the field. It takes a run over from the autopilot. */
  function press() {
    auto = false;
    if (paused) {
      resume();
      return;
    }
    if (game.s.phase === "over") {
      // A press just after the hit is one meant for the run that ended.
      if (performance.now() - overAt < 450) return;
      anew();
    }
    game.flap();
    plate = null;
    publish();
    kick();
  }

  function onPointer(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    field.focus();
    press();
  }
  // A key the game uses is marked used, so the app does not take it as well.
  function onKey(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const { code } = event;
    if (code === "Space" || code === "ArrowUp" || code === "KeyW" || code === "Enter") {
      event.preventDefault();
      if (!event.repeat) press();
    } else if (code === "KeyP") {
      event.preventDefault();
      if (paused) resume();
      else pause();
    } else if (code === "Escape" && game.s.phase === "play" && !paused) {
      event.preventDefault();
      pause();
    }
  }
  // The autopilot flies on while the keyboard is elsewhere.
  function onBlur() {
    if (!auto) pause();
  }
  function onHide() {
    if (document.hidden) pause();
  }

  // Its size in screen pixels also changes when the window's zoom or screen does.
  const sized = new ResizeObserver(fit);
  sized.observe(canvas, { box: "device-pixel-content-box" });
  // The theme reaches the page as an attribute and a sheet of colors. Either one changing is a new look.
  const themed = new MutationObserver(relook);
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  themed.observe(document.head, { childList: true, subtree: true, characterData: true });
  field.addEventListener("pointerdown", onPointer);
  field.addEventListener("keydown", onKey);
  field.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onHide);
  // The mono face may arrive after the first drawing.
  void document.fonts?.ready.then(relook);
  say(READY.title, READY.sub);
  fit();

  return {
    pause,
    /** The captain picked a mode. A run in play ends, and its score counts for the mode it was played in. */
    pick(next: Mode) {
      if (next === mode) return;
      enter(next);
      keep("mode", next);
    },
    /** Starts a run the autopilot flies, or stops the one it is flying. */
    autopilot() {
      const start = !auto;
      settle();
      anew();
      if (start) {
        auto = helped = true;
        game.flap();
        plate = null;
        kick();
      } else say(READY.title, READY.sub);
      publish();
      draw();
    },
    /** What the store holds: the mode last picked, and bests that may have grown in another window. */
    load(kept: Mode | null, theirs: Bests) {
      const grown = MODES.filter((m) => theirs[m] > bests[m]);
      if (grown.length > 0) bests = { ...bests, ...Object.fromEntries(grown.map((m) => [m, theirs[m]])) };
      if (kept && kept !== mode) enter(kept);
      else if (grown.length > 0) publish();
    },
    dispose() {
      cancelAnimationFrame(raf);
      sized.disconnect();
      themed.disconnect();
      field.removeEventListener("pointerdown", onPointer);
      field.removeEventListener("keydown", onKey);
      field.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onHide);
    },
  };
}

function asMode(value: unknown): Mode | null {
  return MODES.find((m) => m === value) ?? null;
}
function asBests(value: unknown): Bests {
  const held: Record<string, unknown> = value && typeof value === "object" ? { ...value } : {};
  const best = (m: Mode) => {
    const n = held[m];
    return typeof n === "number" && n > 0 ? Math.floor(n) : 0;
  };
  return { gentle: best("gentle"), standard: best("standard"), sharp: best("sharp") };
}

const CENTERED = { justifyContent: "center", paddingInline: 0 } as const;
const LIT = { ...CENTERED, borderColor: "var(--accent)", background: "var(--accent-dim)" } as const;

export default function Panel({ store, rail, asks }: PanelProps) {
  const field = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<Session | null>(null);
  const [view, setView] = useState(FIRST);
  // Whether the last press in the panel was the pointer's.
  const byPointer = useRef(false);
  const latest = useRef(store);
  latest.current = store;
  // Our own writes still landing, and how many we have made.
  const writes = useRef({ landing: 0, made: 0 });
  const read = useRef(() => {});

  read.current = () => {
    const at = writes.current.made;
    void Promise.all([store.get("mode"), store.get("best")]).then(([mode, best]) => {
      // A write of ours since then is newer than what this read saw.
      if (writes.current.landing > 0 || writes.current.made !== at) return;
      session.current?.load(asMode(mode), asBests(best));
    });
  };

  useEffect(() => {
    if (!field.current || !canvas.current) return;
    const keep: Keep = (key, value) => {
      const landed = () => {
        writes.current.landing--;
        if (writes.current.landing === 0) read.current();
      };
      writes.current.landing++;
      writes.current.made++;
      // A write that fails leaves the value in this window only.
      void latest.current.set(key, value).then(landed, landed);
    };
    const made = createSession(field.current, canvas.current, setView, keep);
    session.current = made;
    return () => {
      made.dispose();
      session.current = null;
    };
  }, []);

  useEffect(() => {
    read.current();
    return store.subscribe(() => read.current());
  }, [store]);

  const best = view.bests[view.mode];
  useEffect(() => {
    rail?.summarize(best ? [{ text: WORDS[view.mode] }, { text: `best ${best}` }] : null);
  }, [rail, view.mode, best]);

  const collapsed = rail?.collapsed ?? false;
  useEffect(() => {
    if (collapsed) session.current?.pause();
  }, [collapsed]);

  useEffect(
    () =>
      asks?.onFocus(() => {
        if (field.current) focusWithRing(field.current);
      }),
    [asks],
  );

  // After a pointer press on a control the field takes focus, so Space flies at once.
  const act = (move: (session: Session) => void) => () => {
    if (!session.current) return;
    move(session.current);
    if (byPointer.current) field.current?.focus();
  };

  const status = view.auto ? "autopilot" : view.assisted ? "assisted" : best ? `best ${best}` : "";

  return (
    <div
      className="mw"
      onPointerDownCapture={() => {
        byPointer.current = true;
      }}
      onKeyDownCapture={() => {
        byPointer.current = false;
      }}
    >
      <style>{styles}</style>
      <div className="mw-hud">
        <b>merged {view.score}</b>
        <span>{status}</span>
      </div>
      <div className="mw-stage">
        <div ref={field} className="mw-field" tabIndex={0} role="button" aria-label="Game field. Click or press Space to flap.">
          <canvas ref={canvas} style={{ height: FIELD_HEIGHT }} />
        </div>
        <div className="mw-toast" aria-live="polite">
          {view.toast}
        </div>
        <div className="mw-plate" aria-live="polite" hidden={!view.plate} data-high={view.plate?.high ? "" : undefined}>
          <b>{view.plate?.title}</b>
          <span>{view.plate?.sub}</span>
        </div>
      </div>
      <div className="mw-modes" role="group" aria-label="Difficulty">
        {MODES.map((m) => (
          <Button
            key={m}
            variant="secondary"
            size="sm"
            aria-pressed={m === view.mode}
            style={m === view.mode ? LIT : CENTERED}
            onClick={act((s) => s.pick(m))}
          >
            {WORDS[m]}
          </Button>
        ))}
      </div>
      <Button variant="secondary" size="sm" aria-pressed={view.auto} style={view.auto ? LIT : CENTERED} onClick={act((s) => s.autopilot())}>
        Autopilot
      </Button>
      <div className="mw-keys">
        <KeyCap>Space</KeyCap>
        <span>flap</span>
        <KeyCap>P</KeyCap>
        <span>pause</span>
      </div>
    </div>
  );
}
