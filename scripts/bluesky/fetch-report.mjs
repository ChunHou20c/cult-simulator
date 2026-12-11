// Fetches the end-of-Day summaries for one UTC date from the live Nakama
// server and writes them to reports/YYYY-MM-DD.json, for the daily Bluesky
// post. Uses the server-to-server RPC route (http_key), so no player login.
//
//   NAKAMA_URL=https://play.example.com NAKAMA_HTTP_KEY=... \
//     node scripts/bluesky/fetch-report.mjs [YYYY-MM-DD]
//
// The date defaults to yesterday (UTC). A Day belongs to the date it ended on;
// since a new Day opens as soon as one ends, a date can hold several Days.
// Player names (top contributors) are left out: the repo is public.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = (process.env.NAKAMA_URL || "").replace(/\/+$/, "");
const key = process.env.NAKAMA_HTTP_KEY || "";
if (!base || !key) {
  console.error("NAKAMA_URL and NAKAMA_HTTP_KEY are required");
  process.exit(2);
}

const day = (offset) => new Date(Date.now() + offset * 86400e3).toISOString().slice(0, 10);
const date = process.argv[2] || day(-1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`bad date ${date}, want YYYY-MM-DD`);
  process.exit(2);
}
const prev = new Date(Date.parse(date) - 86400e3).toISOString().slice(0, 10);

async function rpc(id, payload) {
  const url = `${base}/v2/rpc/${id}?http_key=${encodeURIComponent(key)}&unwrap`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${id}: HTTP ${res.status} ${body.slice(0, 200)}`);
  return JSON.parse(body);
}

// Every Day that ended on `date` started on `date` or the day before.
const ids = [];
let cursor = "";
for (let page = 0; page < 200; page++) {
  const res = await rpc("list_archive", { cursor });
  for (const d of res.days || []) {
    if (d.dayId.startsWith(date) || d.dayId.startsWith(prev)) ids.push(d.dayId);
  }
  cursor = res.cursor || "";
  if (!cursor) break;
}

const start = Date.parse(`${date}T00:00:00Z`) / 1000;
const days = [];
for (const dayId of ids.sort()) {
  const { summary: s } = await rpc("get_summary", { dayId });
  if (!s || s.endedAt < start || s.endedAt >= start + 86400) continue;
  const { top, ...rest } = s;
  days.push(rest);
}
days.sort((a, b) => a.endedAt - b.endedAt);

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const file = join(root, "reports", `${date}.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify({ date, days }, null, 2) + "\n");
console.log(`wrote reports/${date}.json with ${days.length} Day(s)`);
