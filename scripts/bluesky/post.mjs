// Posts the text of posts/YYYY-MM-DD.txt files to the Bluesky bot account.
//
//   BLUESKY_HANDLE=cultdaily.bsky.social BLUESKY_APP_PASSWORD=... \
//     node scripts/bluesky/post.mjs posts/2026-12-11.txt [...]
//
// DRY_RUN=1 checks the files and prints the records without logging in.
// A file whose text matches one of the account's recent posts is skipped, so
// the same post landing on another branch or a re-run never posts twice.
import { readFileSync } from "node:fs";

const service = (process.env.BLUESKY_SERVICE || "https://bsky.social").replace(/\/+$/, "");
const handle = process.env.BLUESKY_HANDLE || "";
const password = process.env.BLUESKY_APP_PASSWORD || "";
const dryRun = !!process.env.DRY_RUN;
const MAX_GRAPHEMES = 300;

const files = process.argv.slice(2);
if (files.length === 0) {
  console.log("no post files given, nothing to do");
  process.exit(0);
}

const graphemes = (s) => [...new Intl.Segmenter().segment(s)].length;
const utf8 = (s) => Buffer.byteLength(s, "utf8");

// Link and hashtag facets, with UTF-8 byte offsets as the AT Protocol wants.
function facets(text) {
  const out = [];
  const add = (index, len, feature) => {
    const byteStart = utf8(text.slice(0, index));
    out.push({ index: { byteStart, byteEnd: byteStart + utf8(text.slice(index, index + len)) }, features: [feature] });
  };
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, "");
    add(m.index, url.length, { $type: "app.bsky.richtext.facet#link", uri: url });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) {
    const at = m.index + m[1].length;
    add(at, m[2].length + 1, { $type: "app.bsky.richtext.facet#tag", tag: m[2] });
  }
  return out;
}

const posts = files.map((file) => {
  const text = readFileSync(file, "utf8").trim();
  if (!text) throw new Error(`${file} is empty`);
  const n = graphemes(text);
  if (n > MAX_GRAPHEMES) throw new Error(`${file} has ${n} characters, Bluesky allows ${MAX_GRAPHEMES}`);
  const record = { $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), langs: ["en"] };
  const f = facets(text);
  if (f.length) record.facets = f;
  return { file, record };
});

if (dryRun) {
  for (const p of posts) console.log(p.file, JSON.stringify(p.record, null, 2));
  process.exit(0);
}
if (!handle || !password) {
  console.error("BLUESKY_HANDLE (repo variable) and BLUESKY_APP_PASSWORD (repo secret) are required");
  process.exit(2);
}

async function xrpc(method, body, token, query) {
  const url = `${service}/xrpc/${method}${query ? `?${new URLSearchParams(query)}` : ""}`;
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...(body && { "content-type": "application/json" }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const out = await res.text();
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status} ${out.slice(0, 300)}`);
  return JSON.parse(out);
}

const session = await xrpc("com.atproto.server.createSession", { identifier: handle, password });
const recent = await xrpc("com.atproto.repo.listRecords", null, session.accessJwt, {
  repo: session.did, collection: "app.bsky.feed.post", limit: "50",
});
const seen = new Set((recent.records || []).map((r) => (r.value?.text || "").trim()));

for (const { file, record } of posts) {
  if (seen.has(record.text)) {
    console.log(`${file}: already posted, skipping`);
    continue;
  }
  const res = await xrpc("com.atproto.repo.createRecord",
    { repo: session.did, collection: "app.bsky.feed.post", record }, session.accessJwt);
  const rkey = res.uri.split("/").pop();
  console.log(`${file}: posted https://bsky.app/profile/${session.handle}/post/${rkey}`);
  seen.add(record.text);
}
