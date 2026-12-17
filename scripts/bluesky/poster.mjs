// Builds the poster image for one daily post from reports/YYYY-MM-DD.json:
// each cult's emblem, how it did across the date's rounds, and a footer that
// says this is an automated report from a game.
//
//   node scripts/bluesky/poster.mjs reports/2026-12-16.json [out.png]
//
// post.mjs calls renderPoster() and attaches the PNG with its alt text.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const W = 1080;
const H = 1350;
const FONT = "DejaVu Sans, Liberation Sans, Arial, sans-serif";
const BG = "#15110f";
const INK = "#f3eadb";
const MUTED = "#a99f92";
const GOLD = "#e0b44c";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function pack(id) {
  const dir = join(root, "content", "cults", id);
  let manifest = {};
  try { manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")); } catch {}
  const emblemFile = join(dir, "emblem.svg");
  const emblem = existsSync(emblemFile) ? readFileSync(emblemFile) : null;
  return {
    theme: manifest.theme || { primary: "#555", accent: GOLD },
    real: manifest.names === "real",
    emblem: emblem && `data:image/svg+xml;base64,${emblem.toString("base64")}`,
  };
}

// One line per cult across every round (Day) that ended on the date.
export function summarize(report) {
  const days = report.days || [];
  const order = [];
  const cults = new Map();
  for (const day of days) {
    for (const s of day.standings || []) {
      if (!cults.has(s.cult)) {
        order.push(s.cult);
        cults.set(s.cult, { id: s.cult, name: s.name, wins: 0, falls: 0, best: 0, players: 0, rounds: 0 });
      }
      const c = cults.get(s.cult);
      c.name = s.name || c.name;
      c.rounds++;
      c.best = Math.max(c.best, Math.min(1, Math.max(0, s.progress || 0)));
      c.players = Math.max(c.players, s.players || 0);
      if (s.status === "won" || day.winner === s.cult) c.wins++;
      else if (s.status !== "standing") c.falls++;
    }
  }
  const list = order.map((id) => cults.get(id));
  const players = days.reduce((n, d) => n + (d.standings || []).reduce((m, s) => m + (s.players || 0), 0), 0);
  const winners = list.filter((c) => c.wins > 0);
  let headline;
  if (days.length === 0) headline = "No rounds closed today";
  else if (winners.length) headline = winners.map((c) => `${c.name} won${days.length > 1 ? ` ${plural(c.wins, "round")}` : ""}`).join(". ");
  else if (list.every((c) => c.falls === c.rounds)) headline = days.length > 1 ? "Every cult fell, every round" : "Every cult fell";
  else headline = "No cult reached its goal";
  const sub = `${plural(days.length, "round")} closed · ${players === 0 ? "no players joined" : `${plural(players, "player")} joined`}`;
  return { list, headline, sub, rounds: days.length };
}

function status(c, rounds) {
  if (c.wins) return { text: rounds > 1 ? `Won ${c.wins} of ${rounds} rounds` : "Won", color: GOLD };
  if (c.falls === c.rounds) return { text: rounds === 1 ? "Fell" : rounds === 2 ? "Fell in both rounds" : `Fell in all ${rounds} rounds`, color: MUTED };
  return { text: rounds === 1 ? "Did not win" : `No wins in ${rounds} rounds`, color: INK };
}

function dateLabel(date) {
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// Wraps a line to fit roughly `max` characters (DejaVu Sans averages ~0.58em).
function wrap(text, max) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && (line + " " + word).length > max) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

export function posterSvg(report) {
  const { list, headline, sub, rounds } = summarize(report);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
  out.push(`<rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="28" fill="none" stroke="${GOLD}" stroke-opacity="0.35" stroke-width="2"/>`);
  out.push(`<g font-family="${FONT}">`);
  out.push(`<text x="80" y="112" font-size="24" letter-spacing="5" fill="${GOLD}" font-weight="bold">CULT SIMULATOR · DAILY WORLD REPORT</text>`);
  out.push(`<text x="80" y="186" font-size="54" font-weight="bold" fill="${INK}">${esc(dateLabel(report.date))}</text>`);
  const head = wrap(headline, 40).slice(0, 2);
  head.forEach((l, i) => out.push(`<text x="80" y="${250 + i * 46}" font-size="38" fill="${INK}">${esc(l)}</text>`));
  const subY = 250 + head.length * 46 + 4;
  out.push(`<text x="80" y="${subY}" font-size="26" fill="${MUTED}">${esc(sub)}</text>`);

  const top = subY + 44;
  const bottom = H - 190;
  const rowH = list.length ? Math.min(150, (bottom - top) / list.length) : 0;
  const icon = Math.min(100, rowH - 22);
  list.forEach((c, i) => {
    const p = pack(c.id);
    const y = top + i * rowH;
    const cy = y + rowH / 2;
    const st = status(c, rounds);
    const x = 80 + icon + 32;
    const barW = W - 80 - x;
    if (i > 0) out.push(`<line x1="80" x2="${W - 80}" y1="${y}" y2="${y}" stroke="${INK}" stroke-opacity="0.08" stroke-width="2"/>`);
    if (p.emblem) out.push(`<image x="80" y="${cy - icon / 2}" width="${icon}" height="${icon}" href="${p.emblem}"/>`);
    else out.push(`<circle cx="${80 + icon / 2}" cy="${cy}" r="${icon / 2}" fill="${p.theme.primary}"/>`);
    const name = c.name.length > 30 ? `${c.name.slice(0, 29)}…` : c.name;
    out.push(`<text x="${x}" y="${cy - 14}" font-size="32" font-weight="bold" fill="${INK}">${esc(name)}</text>`);
    out.push(`<text x="${W - 80}" y="${cy - 14}" font-size="26" text-anchor="end" fill="${MUTED}">${Math.round(c.best * 100)}%</text>`);
    const tag = p.real ? "real history" : "fiction";
    out.push(`<text x="${x}" y="${cy + 22}" font-size="24" fill="${st.color}">${esc(st.text)}<tspan fill="${MUTED}">&#160;· ${esc(plural(c.players, "player"))} · ${tag}</tspan></text>`);
    out.push(`<rect x="${x}" y="${cy + 38}" width="${barW}" height="10" rx="5" fill="${INK}" fill-opacity="0.1"/>`);
    if (c.best > 0) out.push(`<rect x="${x}" y="${cy + 38}" width="${Math.max(10, barW * c.best)}" height="10" rx="5" fill="${c.wins ? GOLD : p.theme.accent}"/>`);
  });

  out.push(`<line x1="80" x2="${W - 80}" y1="${H - 168}" y2="${H - 168}" stroke="${GOLD}" stroke-opacity="0.35" stroke-width="2"/>`);
  out.push(`<text x="80" y="${H - 118}" font-size="24" fill="${MUTED}">An automated daily report from an online strategy game.</text>`);
  out.push(`<text x="80" y="${H - 84}" font-size="24" fill="${MUTED}">Not a real group. Progress bars show each cult's best run.</text>`);
  out.push(`<text x="${W - 80}" y="${H - 84}" font-size="24" text-anchor="end" fill="${GOLD}">#CultSimulator</text>`);
  out.push(`</g></svg>`);
  return out.join("\n");
}

// Alt text for screen readers: the same facts as the poster, in words.
export function posterAlt(report) {
  const { list, headline, sub, rounds } = summarize(report);
  const lines = list.map((c) => `${c.name}: ${status(c, rounds).text.toLowerCase()}, best progress ${Math.round(c.best * 100)}%, ${plural(c.players, "player")}.`);
  return `Cult Simulator daily world report poster for ${dateLabel(report.date)}. ${headline}. ${sub}. ${lines.join(" ")} An automated report from an online game, not a real group.`.slice(0, 2000);
}

export async function renderPoster(report) {
  const { Resvg } = await import("@resvg/resvg-js");
  const svg = posterSvg(report);
  const png = new Resvg(svg, {
    font: { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" },
    fitTo: { mode: "original" },
  }).render().asPng();
  return { png, alt: posterAlt(report), width: W, height: H };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node scripts/bluesky/poster.mjs reports/YYYY-MM-DD.json [out.png]");
    process.exit(2);
  }
  const report = JSON.parse(readFileSync(file, "utf8"));
  const out = process.argv[3] || file.replace(/\.json$/, ".png");
  const { png, alt } = await renderPoster(report);
  writeFileSync(out, png);
  console.log(`wrote ${out} (${Math.round(png.length / 1024)} KB)\nalt: ${alt}`);
}
