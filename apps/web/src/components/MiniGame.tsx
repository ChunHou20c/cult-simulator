// The mini game overlay. It draws the round the server seeded, records raw
// inputs (ms since the round started, plus a direction for a flick), and
// sends them. Grades shown here are a preview; the server scores the inputs.
import { useEffect, useRef, useState } from "react";
import { finishRound } from "../game";
import { CAULDRON_GAP, CAULDRON_LANES, MAX_INPUTS, cauldronAt, cauldronGrade, cauldronLane, FLICK_X, FLICK_Y, FLICK_SPEED, flickGrade, layout, MOLE_BONUS, MOLE_DECOY, needle, SNUFF_RING, SNUFF_SPOTS, snuffGrade, snuffHit, spaced, strangerX, timingGrade, WHACK_COLS, WHACK_ROWS, whackGrade, whackHit, type Drop, type Input, type Layout } from "../minigame/core";
import { iconOf, type ActionDef } from "../packs";
import type { Round } from "../store";
import { gradeMark, SlotIcon } from "./SlotIcon";

interface Pop { x: number; y: number; g: number; at: number }

export function MiniGame({ round, def }: { round: Round; def: ActionDef }) {
  const l = useRef<Layout>(layout(round.game, round.seed)).current;
  const inputs = useRef<Input[]>([]);
  const [, frame] = useState(0);
  const [pops, setPops] = useState<Pop[]>([]);
  const box = useRef<SVGSVGElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const done = useRef(false);
  const out = useRef<boolean[]>((l.candles ?? []).map(() => false)); // snuff: candles already out
  const hit = useRef<(number | null)[]>((l.moles ?? []).map(() => null)); // whack: when each pop was hit
  const t = performance.now() - round.at;

  const finish = (skip = false) => {
    if (done.current) return;
    done.current = true;
    finishRound(inputs.current, skip);
  };

  // Redraw every frame; end the round when its time is up or every input is used.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const now = performance.now() - round.at;
      if (now >= l.lengthMs) return finish();
      const used = spaced(l.game, inputs.current).length;
      if (l.game === "timing" && used >= 3) return finish();
      if (l.game === "flick" && used >= 3 && now > inputs.current[inputs.current.length - 1].t + 700) return finish();
      if (l.game === "beat" && now > l.beats![5] + 260) return finish();
      if (l.game === "snuff" && out.current.every(Boolean)) return finish();
      if (l.game === "cauldron") {
        moveCauldron(laneX(want.current)); // retry a move dropped for coming too soon after the last
        landDrops(now);
      }
      if (l.game === "whack" && l.moles!.every((m, k) => m.kind === MOLE_DECOY || hit.current[k] !== null) && now > Math.max(...hit.current.map((h) => h ?? 0)) + 500) return finish();
      frame((n) => n + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Cauldron: show a grade as each drop lands (a bad one only when caught).
  const landed = useRef(0);
  const landDrops = (now: number) => {
    const drops = l.drops!;
    while (landed.current < drops.length && drops[landed.current].start + drops[landed.current].fallMs <= now) {
      const d = drops[landed.current++];
      const g = cauldronGrade(d, spaced("cauldron", inputs.current));
      if (d.bad && g === 0) continue;
      setPops((ps) => [...ps, { x: laneX(d.lane), y: 0.72, g: d.bad ? 0 : g, at: performance.now() }]);
    }
  };
  const want = useRef(1); // the lane the player last asked for
  const moveCauldron = (x: number) => {
    const lane = (want.current = cauldronLane(x));
    const at = performance.now() - round.at;
    const kept = inputs.current; // every input pushed here is one the server keeps
    const last = kept[kept.length - 1];
    if (cauldronAt(kept, at).lane === lane) return;
    // Too soon after the last move, or out of moves (the server rejects a
    // round with more than MAX_INPUTS): the frame loop retries.
    if ((last && at - last.t < CAULDRON_GAP) || kept.length >= MAX_INPUTS) return;
    inputs.current.push({ t: at, x: laneX(lane) });
  };
  const dragging = useRef(false);
  useEffect(() => {
    if (l.game !== "cauldron") return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const { lane } = cauldronAt(spaced("cauldron", inputs.current), Infinity);
      moveCauldron(laneX(Math.max(0, Math.min(CAULDRON_LANES - 1, lane + (e.key === "ArrowLeft" ? -1 : 1)))));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const toUnits = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const at = performance.now() - round.at;
    const p = toUnits(e);
    if (l.game === "flick") {
      down.current = p;
      return;
    }
    if (l.game === "cauldron") {
      dragging.current = true;
      moveCauldron(p.x);
      return;
    }
    if (l.game === "snuff") {
      const kept = spaced("snuff", inputs.current);
      const i = { t: at, x: p.x, y: p.y };
      inputs.current.push(i);
      if (spaced("snuff", inputs.current).length === kept.length) return;
      const k = snuffHit(l, out.current, i);
      if (k >= 0) out.current[k] = true;
      setPops((ps) => [...ps, { x: p.x, y: p.y - 0.06, g: k >= 0 ? snuffGrade(l.candles![k], at) : 0, at: performance.now() }]);
      return;
    }
    if (l.game === "whack") {
      const kept = spaced("whack", inputs.current);
      const i = { t: at, x: p.x, y: p.y };
      inputs.current.push(i);
      if (spaced("whack", inputs.current).length === kept.length) return;
      const k = whackHit(l, hit.current.map((h) => h !== null), i);
      if (k >= 0) hit.current[k] = at;
      const m = k >= 0 ? l.moles![k] : null;
      const g = !m || m.kind === MOLE_DECOY ? 0 : whackGrade(m, at);
      // A tap that misses every hole or pop shows no mark: only hits and decoys answer.
      if (m) setPops((ps) => [...ps, { x: WHACK_COLS[m.hole % 3], y: WHACK_ROWS[Math.trunc(m.hole / 3)] - 0.1, g, at: performance.now() }]);
      return;
    }
    const kept = spaced(l.game, inputs.current);
    inputs.current.push({ t: at });
    if (spaced(l.game, inputs.current).length === kept.length) return; // too soon after the last tap
    if (l.game === "timing" && kept.length < 3) {
      setPops((ps) => [...ps, { x: 0.1 + 0.8 * needle(l.periodMs!, at), y: 0.4, g: timingGrade(l, kept.length, at), at: performance.now() }]);
    }
    if (l.game === "beat") {
      const near = l.beats!.reduce((b, x) => (Math.abs(x - at) < Math.abs(b - at) ? x : b));
      const err = Math.abs(near - at);
      setPops((ps) => [...ps, { x: 0.5, y: 0.22, g: err <= 60 ? 1 : err <= 140 ? 0.6 : 0, at: performance.now() }]);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (l.game !== "cauldron" || !dragging.current) return;
    // A little stickiness at lane edges, so a finger resting on one doesn't jitter.
    const x = toUnits(e).x;
    if (Math.abs(x - laneX(want.current)) > 0.5 / CAULDRON_LANES + 0.03) moveCauldron(x);
  };

  const onUp = (e: React.PointerEvent) => {
    dragging.current = false;
    if (l.game !== "flick" || !down.current) return;
    const at = performance.now() - round.at;
    const p = toUnits(e);
    const s = down.current;
    down.current = null;
    // A drag throws along the drag; a plain tap throws toward the tapped point.
    let dx = p.x - s.x, dy = p.y - s.y;
    if (Math.hypot(dx, dy) < 0.04) { dx = p.x - FLICK_X; dy = p.y - FLICK_Y; }
    if (dy >= 0) return;
    const kept = spaced("flick", inputs.current);
    if (kept.length >= 3) return;
    inputs.current.push({ t: at, x: dx, y: dy });
    if (spaced("flick", inputs.current).length === kept.length) return;
    const k = kept.length, st = l.strangers![k];
    const n = Math.hypot(dx, dy);
    const tt = (FLICK_Y - st.y) / ((-dy / n) * FLICK_SPEED);
    const g = flickGrade(st, { t: at, x: dx, y: dy });
    setPops((ps) => [...ps, { x: FLICK_X + (dx / n) * FLICK_SPEED * tt, y: st.y - 0.06, g, at: performance.now() + tt * 1000 }]);
  };

  const now = performance.now();
  const slot = iconOf(def);
  const skin = def.skin ?? {};
  return (
    <div className="minigame" role="dialog" aria-label="Mini game">
      <div className="mg-head">
        <span className={`mg-slot slot-${slot}`}><SlotIcon slot={slot} size={22} /></span>
        <span className="mg-bar"><span style={{ width: `${Math.min(100, (t / l.lengthMs) * 100)}%` }} /></span>
        <button className="round mg-skip" onClick={() => finish(true)} aria-label="Skip the mini game" title="Skip">⏭</button>
      </div>
      <svg ref={box} className="mg-field" viewBox="0 0 100 100" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { down.current = null; dragging.current = false; }}>
        {l.game === "flick" && <Flick l={l} t={t} inputs={spaced("flick", inputs.current)} skin={skin} />}
        {l.game === "timing" && <Timing l={l} t={t} next={spaced("timing", inputs.current).length} skin={skin} />}
        {l.game === "beat" && <Beat l={l} t={t} skin={skin} />}
        {l.game === "snuff" && <Snuff l={l} t={t} out={out.current} />}
        {l.game === "cauldron" && <Cauldron l={l} t={t} inputs={spaced("cauldron", inputs.current)} skin={skin} />}
        {l.game === "whack" && <Whack l={l} t={t} hit={hit.current} skin={skin} />}
        {pops.filter((p) => now >= p.at && now - p.at < 700).map((p, i) => (
          <text key={i} x={p.x * 100} y={p.y * 100 - (now - p.at) / 60} className={`mg-pop g${Math.round(p.g * 10)}`} textAnchor="middle">{gradeMark(p.g)}</text>
        ))}
      </svg>
    </div>
  );
}

function Flick({ l, t, inputs, skin }: { l: Layout; t: number; inputs: Input[]; skin: ActionDef["skin"] & {} }) {
  const next = inputs.length;
  return (
    <g>
      {l.strangers!.map((s, k) => {
        if (t < s.start) return null;
        const x = strangerX(s, t);
        if (x < -0.15 || x > 1.15) return null;
        return (
          <g key={k} opacity={k === next ? 1 : 0.45}>
            {k === next && <circle cx={x * 100} cy={s.y * 100} r={7} className="mg-target" />}
            <text x={x * 100} y={s.y * 100 + 3.5} textAnchor="middle" className="mg-emoji">{skin.target ?? "🧑"}</text>
          </g>
        );
      })}
      {inputs.map((i, k) => {
        const n = Math.hypot(i.x!, i.y!);
        const d = (FLICK_SPEED * (t - i.t)) / 1000;
        const y = FLICK_Y + (i.y! / n) * d;
        if (y < l.strangers![k].y) return null;
        return <text key={k} x={(FLICK_X + (i.x! / n) * d) * 100} y={y * 100 + 2.5} textAnchor="middle" className="mg-emoji small">{skin.item ?? "📄"}</text>;
      })}
      {next < 3 && <text x={FLICK_X * 100} y={FLICK_Y * 100 + 2.5} textAnchor="middle" className="mg-emoji small">{skin.item ?? "📄"}</text>}
      <text x={92} y={96} textAnchor="end" className="mg-count">{"●".repeat(3 - Math.min(3, next))}</text>
    </g>
  );
}

function Timing({ l, t, next, skin }: { l: Layout; t: number; next: number; skin: ActionDef["skin"] & {} }) {
  const z = l.zones![Math.min(next, 2)];
  const x = (v: number) => 10 + 80 * v;
  return (
    <g>
      <rect x={10} y={46} width={80} height={8} rx={4} className="mg-track" />
      {next < 3 && (
        <>
          <rect x={x(z.c - z.w)} y={44} width={160 * z.w} height={12} rx={3} className="mg-zone" />
          <rect x={x(z.c - z.w * 0.4)} y={44} width={64 * z.w} height={12} rx={3} className="mg-zone-perfect" />
          <text x={x(z.c)} y={38} textAnchor="middle" className="mg-emoji">{skin.zone ?? "◆"}</text>
        </>
      )}
      <rect x={x(needle(l.periodMs!, t)) - 1} y={40} width={2} height={20} rx={1} className="mg-needle" />
      <text x={50} y={80} textAnchor="middle" className="mg-count">{"●".repeat(Math.max(0, 3 - next))}</text>
    </g>
  );
}

function Beat({ l, t, skin }: { l: Layout; t: number; skin: ActionDef["skin"] & {} }) {
  const next = l.beats!.find((b) => b > t - 140);
  const lead = next !== undefined ? next - t : Infinity;
  const pulse = l.beats!.some((b) => Math.abs(b - t) < 90);
  return (
    <g>
      {lead > -140 && lead < 800 && <circle cx={50} cy={50} r={14 + Math.max(0, lead) / 22} className="mg-approach" />}
      <circle cx={50} cy={50} r={pulse ? 15.5 : 14} className="mg-drum" />
      <text x={50} y={54} textAnchor="middle" className="mg-emoji">{skin.zone ?? "●"}</text>
    </g>
  );
}

// Snuff: candles on a ring are lit one by one; tap each out before it burns
// down. Unlit spots stand dim, a lit flame shrinks as it burns.
function Snuff({ l, t, out }: { l: Layout; t: number; out: boolean[] }) {
  const spots = Array.from({ length: SNUFF_SPOTS }, (_, k) => {
    const a = (k / SNUFF_SPOTS) * 2 * Math.PI - Math.PI / 2;
    return { x: 50 + SNUFF_RING * 100 * Math.cos(a), y: 50 + SNUFF_RING * 100 * Math.sin(a) };
  });
  return (
    <g>
      <circle cx={50} cy={50} r={SNUFF_RING * 100} className="mg-ring" />
      {spots.map((s, k) => <rect key={k} x={s.x - 2} y={s.y - 1} width={4} height={7} rx={0.8} className="mg-candle" />)}
      {l.candles!.map((c, k) => {
        const age = t - c.start;
        if (age < 0) return null;
        if (out[k]) return age < c.burnMs + 600 ? <text key={k} x={c.x * 100} y={c.y * 100 - 3} textAnchor="middle" className="mg-smoke">~</text> : null;
        if (age > c.burnMs) return null;
        const f = 1 - age / c.burnMs;
        return (
          <g key={k}>
            <circle cx={c.x * 100} cy={c.y * 100 - 3} r={7} className="mg-target" />
            <ellipse cx={c.x * 100} cy={c.y * 100 - 2 - 2.5 * f} rx={1.2 + 0.8 * f} ry={2 + 2.5 * f} className="mg-flame" />
          </g>
        );
      })}
      <text x={50} y={53} textAnchor="middle" className="mg-count">{out.filter(Boolean).length}/{out.length}</text>
    </g>
  );
}

// Cauldron: ingredients fall down three lanes; tap or drag (or use the arrow
// keys) to slide the cauldron under each one, and keep it away from the bad
// ones. The cauldron glides to its lane on screen, but the server only asks
// which lane it was in when a drop landed.
export const laneX = (lane: number) => (lane + 0.5) / CAULDRON_LANES;
const RIM_Y = 0.82, TOP_Y = 0.04;
const DEFAULT_ITEMS = ["🌿", "🍄", "🐸", "🦴", "🌶️", "🧄"];
const graphemes = (s: string) => {
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  return seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s);
};

function Cauldron({ l, t, inputs, skin }: { l: Layout; t: number; inputs: Input[]; skin: ActionDef["skin"] & {} }) {
  const items = useRef(skin.item ? graphemes(skin.item) : DEFAULT_ITEMS).current;
  const shown = useRef({ x: laneX(1), t }).current;
  // Glide toward the lane the inputs say (about 80 ms to cross one lane).
  const goal = laneX(cauldronAt(inputs, t).lane);
  const step = Math.max(0, t - shown.t) / 80 / CAULDRON_LANES;
  shown.x = Math.abs(goal - shown.x) <= step ? goal : shown.x + Math.sign(goal - shown.x) * step;
  shown.t = t;
  const cx = shown.x * 100, cy = RIM_Y * 100;
  const drops = l.drops!;
  const good = drops.filter((d) => !d.bad);
  const caught = good.filter((d) => t >= d.start + d.fallMs && cauldronGrade(d, inputs) > 0).length;
  let g = 0; // index among good drops, for the ingredient picture
  return (
    <g>
      {[1, 2].map((k) => <line key={k} x1={(k / CAULDRON_LANES) * 100} x2={(k / CAULDRON_LANES) * 100} y1={4} y2={92} className="mg-lane" />)}
      {drops.map((d: Drop, k) => {
        const pic = d.bad ? skin.target ?? "☠️" : items[g++ % items.length];
        const age = t - d.start;
        if (age < 0) return null;
        const f = age / d.fallMs;
        const x = laneX(d.lane) * 100;
        if (f >= 1) {
          // Landed: a caught drop vanishes into the brew, a missed one falls past.
          if (cauldronAt(inputs, d.start + d.fallMs).lane === d.lane) return null;
          const y = RIM_Y + (f - 1) * (RIM_Y - TOP_Y);
          if (y > 1.05) return null;
          return <text key={k} x={x} y={y * 100 + 3} textAnchor="middle" className="mg-emoji drop" opacity={0.35}>{pic}</text>;
        }
        const y = TOP_Y + f * f * 0.35 * (RIM_Y - TOP_Y) + f * 0.65 * (RIM_Y - TOP_Y);
        return (
          <g key={k} transform={`rotate(${(age / 6) % 360 * (k % 2 ? 1 : -1)} ${x} ${y * 100})`}>
            {d.bad && <circle cx={x} cy={y * 100} r={6.5} className="mg-bad" />}
            <text x={x} y={y * 100 + 3.5} textAnchor="middle" className="mg-emoji drop">{pic}</text>
          </g>
        );
      })}
      <g transform={`translate(${cx} ${cy})`}>
        <path d="M-12 0 Q-13 12 -6 14 L6 14 Q13 12 12 0 Z" className="mg-pot" />
        <rect x={-8} y={13} width={2.5} height={4} rx={1} className="mg-pot" />
        <rect x={5.5} y={13} width={2.5} height={4} rx={1} className="mg-pot" />
        <ellipse cx={0} cy={0} rx={12.5} ry={3} className="mg-rim" />
        <ellipse cx={0} cy={0.3} rx={10.5} ry={2} className="mg-brew" />
        {[0, 1, 2].map((b) => {
          const ph = ((t / 700 + b / 3) % 1);
          return <circle key={b} cx={-6 + b * 6} cy={-ph * 5} r={0.8 + ph * 0.8} opacity={1 - ph} className="mg-bubble" />;
        })}
      </g>
      <text x={95} y={8} textAnchor="end" className="mg-count">{caught}/{good.length}</text>
    </g>
  );
}

// Whack: things pop out of a 3x3 grid of holes; tap them before they duck
// back, leave the decoys alone, and catch the one quick bonus. Each round is
// one of three modes (steady, pairs, rush), named at the start.
const WHACK_MODE_NAME = ["Steady", "Pairs!", "Rush!"];
const RISE_MS = 110;

function Whack({ l, t, hit, skin }: { l: Layout; t: number; hit: (number | null)[]; skin: ActionDef["skin"] & {} }) {
  const holes = Array.from({ length: 9 }, (_, h) => ({ x: WHACK_COLS[h % 3] * 100, y: WHACK_ROWS[Math.trunc(h / 3)] * 100 }));
  const got = l.moles!.reduce((a, m, k) => a + (m.kind !== MOLE_DECOY && hit[k] !== null ? 1 : 0), 0);
  const of = l.moles!.filter((m) => m.kind !== MOLE_DECOY).length;
  return (
    <g>
      <defs>
        {holes.map((p, h) => (
          <clipPath key={h} id={`mg-hole-${h}`}><rect x={p.x - 13} y={p.y - 24} width={26} height={25.5} /></clipPath>
        ))}
      </defs>
      {holes.map((p, h) => <ellipse key={h} cx={p.x} cy={p.y} rx={10} ry={3.6} className="mg-hole" />)}
      {l.moles!.map((m, k) => {
        const age = t - m.start;
        const h = hit[k];
        const gone = h !== null ? t - h : -1;
        if (age < 0 || (h === null && age > m.upMs) || gone > 220) return null;
        // Rise at the start, sink at the end; a hit squashes it down.
        let rise = Math.min(1, age / RISE_MS, (m.upMs - age) / RISE_MS);
        if (h !== null) rise = Math.max(0, 1 - gone / 220);
        const p = holes[m.hole];
        const face = m.kind === MOLE_DECOY ? skin.decoy ?? "👮" : m.kind === MOLE_BONUS ? skin.bonus ?? "💰" : skin.target ?? "🙋";
        return (
          <g key={k} clipPath={`url(#mg-hole-${m.hole})`}>
            {m.kind === MOLE_BONUS && h === null && <circle cx={p.x} cy={p.y - 6 + 13 * (1 - rise)} r={8.5} className="mg-bonus" />}
            <text x={p.x} y={p.y - 1.5 + 13 * (1 - rise)} textAnchor="middle" className={`mg-mole${h !== null ? " mg-bonked" : ""}`}>{face}</text>
          </g>
        );
      })}
      {holes.map((p, h) => <path key={h} d={`M${p.x - 10} ${p.y} A10 3.6 0 0 0 ${p.x + 10} ${p.y}`} className="mg-hole-lip" />)}
      {t < 900 && <text x={50} y={12} textAnchor="middle" className="mg-mode" opacity={Math.min(1, (900 - t) / 300)}>{WHACK_MODE_NAME[l.mode ?? 0]}</text>}
      <text x={92} y={96} textAnchor="end" className="mg-count">{got}/{of}</text>
    </g>
  );
}
