// Checks that the client's mini game mirror (apps/web/src/minigame/core.ts)
// matches the server's golden values (server/minigame TestLayoutGolden).
//   node --experimental-strip-types scripts/check-minigame.mjs
import { rng, layout, score } from "../apps/web/src/minigame/core.ts";

const r = rng(12345);
const want = [0.97972826776094735, 0.30675226449966431, 0.484205421525985];
let ok = true;
for (const w of want) {
  const got = r();
  if (got !== w) { console.error(`mulberry32 mismatch: ${got} != ${w}`); ok = false; }
}
const b = layout("beat", 12345);
if (b.beats[1] !== 1860 || b.lengthMs !== 5200) { console.error("beat layout mismatch", b); ok = false; }
// Seed 777, printed by the Go side.
if (layout("flick", 777).strangers[1].speed !== 0.47460059002041816) { console.error("flick layout mismatch"); ok = false; }
if (layout("timing", 777).zones[2].c !== 0.3154323977883905) { console.error("timing layout mismatch"); ok = false; }
const sn = layout("snuff", 777).candles[2];
if (sn.start !== 1580.9381357906386 || sn.x !== 0.2228718707889797) { console.error("snuff layout mismatch", sn); ok = false; }
const sl = layout("snuff", 99);
if (score("snuff", 99, sl.candles.map((c) => ({ t: c.start + 100, x: c.x, y: c.y }))).q !== 1) { console.error("perfect snuff round did not score 1"); ok = false; }
const cd = layout("cauldron", 777).drops;
if (cd[3].start !== 1939.6046601328999 || cd[3].lane !== 2 || !cd[2].bad) { console.error("cauldron layout mismatch", cd); ok = false; }
let prevLand = 0;
const cin = [];
for (const d of cd) { if (!d.bad) cin.push({ t: prevLand + 1, x: (d.lane + 0.5) / 3 }); prevLand = d.start + d.fallMs; }
if (score("cauldron", 777, cin).q !== 1) { console.error("perfect cauldron round did not score 1"); ok = false; }
const wl = layout("whack", 777), wm = wl.moles[3];
if (wl.mode !== 2 || wl.moles.length !== 12 || wm.hole !== 6 || wm.start !== 1772.7272727272727 || wm.upMs !== 694.5454545454545 || wl.lengthMs !== 5320) { console.error("whack layout mismatch", wl.mode, wm, wl.lengthMs); ok = false; }
for (let seed = 1; seed < 60; seed++) {
  const w = layout("whack", seed);
  let last = -1;
  const taps = w.moles.filter((m) => m.kind !== 1).map((m) => {
    let t = m.start + 100;
    if (t - last < 50) t = last + 60;
    last = t;
    return { t, x: [0.2, 0.5, 0.8][m.hole % 3], y: [0.3, 0.55, 0.8][Math.trunc(m.hole / 3)] };
  });
  if (score("whack", seed, taps).q !== 1) { console.error("perfect whack round did not score 1", seed); ok = false; break; }
}
const perfect = score("beat", 12345, b.beats.map((t) => ({ t })));
if (perfect.q !== 1) { console.error("perfect beat round did not score 1", perfect); ok = false; }
console.log(ok ? "minigame mirror matches the server" : "MISMATCH");
process.exit(ok ? 0 : 1);
