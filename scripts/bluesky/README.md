# Daily Bluesky post

The bot account (cultdaily.bsky.social) posts one short summary of each UTC
date's shared world.

1. **daily report** workflow (00:17 UTC, retried at 04, 08, 14 and 20 UTC
   because GitHub starts scheduled runs late or skips them; each run fetches
   any of the last 3 dates that has no report yet): `fetch-report.mjs` calls the
   `list_archive` and `get_summary` RPCs on the live server with the runtime
   `http_key` and commits `reports/YYYY-MM-DD.json` (every Day that ended on
   that date; player names left out, the repo is public).
2. **Daily Claude task** (scheduled after the report): reads the report,
   writes at most 300 characters to `posts/YYYY-MM-DD.txt` and pushes it to
   `main`.
3. **bluesky post** workflow (push of `posts/*.txt` to `main`): `post.mjs`
   checks the length, adds link and hashtag facets, skips text the account
   already posted, and posts. It attaches a poster image (1080x1350 PNG, with
   alt text) that `poster.mjs` draws from `reports/YYYY-MM-DD.json` for the
   same date: each cult's emblem, result and best progress, plus a footer
   saying it's an automated game report. No report, or a render error, means
   a text-only post. The run keeps the PNGs as a `posters` artifact.

Tone: the account reads as an automated game experiment, never as a real group
recruiting. Real cults' tragic endings are reported as losses, never praised.

## Settings (Settings > Secrets and variables > Actions, repository level)

| Name | Kind | Value |
| --- | --- | --- |
| `BLUESKY_HANDLE` | variable | `cultdaily.bsky.social` |
| `BLUESKY_APP_PASSWORD` | secret | an app password from Bluesky settings |
| `NAKAMA_URL` | variable | public https URL of Nakama, e.g. `https://play.example.com` |
| `NAKAMA_HTTP_KEY` | secret | `NAKAMA_HTTP_KEY` from `deploy/.env` |

## Try it locally

    npm ci --prefix scripts/bluesky
    node scripts/bluesky/poster.mjs reports/2026-12-16.json /tmp/poster.png
    DRY_RUN=1 POSTER_DIR=/tmp node scripts/bluesky/post.mjs posts/2026-12-11.txt
    NAKAMA_URL=... NAKAMA_HTTP_KEY=... node scripts/bluesky/fetch-report.mjs 2026-12-10
