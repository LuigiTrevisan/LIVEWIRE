# LIVEWIRE: a private concert log and music library

A mobile-first, single-owner log of your shows, tickets and CDs. React + Vite + TypeScript, a Cloudflare Worker with D1 and R2, and Cloudflare Access in front. Installable (PWA), works offline, English and Brazilian Portuguese.

## What it does

**Shows**
- Bands have a status (*on the list*, *ticket secured*, *seen live*) that follows the shows you log. A status set by hand is never downgraded.
- One bill is one night, with one record per band: each keeps its own ticket, rating, review, tour and setlist.
- Ratings (1 to 10), reviews, notes, ticket price and link, memories, posters and attachments (JPG, PNG, WebP, PDF up to 12 MB; posters up to 40 MB). PDFs open inside the app.
- Setlists from setlist.fm, or the band's recent shows and a likely setlist when the night has none yet. You can always type one.
- Share links: one show, read-only, no login, expiring the day after the show. The page and its files are saved on the visitor's phone, so tickets open without a signal.
- A shared page can lead with a poster and shows PDFs page by page.

**Music**
- CDs in four lists: *owned*, *to buy*, *to hear*, *heard*. An album can be on *to hear* and on *owned* or *to buy* at once.
- Each album has a sheet with 30-second previews (iTunes Search API) and an "Open in Spotify" button.
- Add albums by barcode scan, discography or pasted list. Lookups use MusicBrainz and the Cover Art Archive, from the browser.

**Overview and stats**: the wall (next show, tickets, posters) and a stats page.

## Local development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

On `localhost` the front end runs in **demo mode**: data lives in the browser's localStorage (seeded on first load; reset it by clearing the `livewire-demo-v1` key). Server-only features (setlist lookup, share links) say so instead of failing.

To run the real Worker against a local D1:

```bash
cp .dev.vars.example .dev.vars      # keeps APP_ENV=development; add SETLIST_API_KEY if you have one
npm run db:local                    # apply migrations to the local database
npm run build                       # wrangler dev serves the built output in dist/
npx wrangler dev
```

Checks (also run by CI on every push): `npm run typecheck`, `npm test`, `npm run build`.

## Deploying on Cloudflare

Pushes to `main` are built and deployed by Cloudflare's Git integration. Use these commands in the project's build settings:

- Build command: `npm run build`
- Deploy command: `npx wrangler d1 migrations apply livewire-db --remote && npx wrangler deploy`

The migrations run before the new code goes live, so a deploy that needs a new column never meets an old database.

### One-time setup

1. Create a D1 database named `livewire-db` and put its ID in `wrangler.jsonc`. Create an R2 bucket named `livewire-media`.
2. Put the whole site behind a Cloudflare Access application (an allow policy for your own identity). The API is under `/api/*`.
3. Give the Worker the Access details so it can verify the login itself:
   - `ACCESS_TEAM_DOMAIN`: the issuer, e.g. `https://example.cloudflareaccess.com`
   - `ACCESS_AUD`: the Access application's AUD tag
   - `npx wrangler secret put ACCESS_TEAM_DOMAIN`, then the same for `ACCESS_AUD`
4. **Share links need one exception.** Add a second Access application for the hostname and path `your-domain/s/*` with a **Bypass** policy. Nothing else is public: `/api/*` still checks the Access token inside the Worker.
5. Optional, for setlists: get a free key at <https://www.setlist.fm/settings/api> and run `npx wrangler secret put SETLIST_API_KEY`. The key never reaches the browser. setlist.fm allows about two requests a second per key, so the Worker spaces its calls and retries a "busy" answer, and keeps answers for ten minutes at most (their terms ask for short-term caching and a credit, which the app shows).
6. Attach your custom domain and switch off the `workers.dev` route so the app cannot be reached outside Access.

`wrangler.jsonc` sets `APP_ENV=production`. The Worker only skips the Access check on `localhost` when `APP_ENV` is *not* `production`, so the deployed Worker can never be opened up by a `localhost` Host header.

## How it is put together

| Path | What lives there |
| --- | --- |
| `src/` | The app. Pure logic is plain TypeScript shared with the Worker. |
| `src/api.ts` | The client API: calls the Worker, or runs the same logic on localStorage in demo mode. |
| `worker/index.ts` | The Worker: Access check, routes, D1 and R2, share pages. |
| `migrations/` | Ordered D1 migrations. Apply them with the migration commands. |
| `public/sw.js` | The app's service worker (shell, archive, files, covers). |
| `src/shareOffline.ts` | The share page's script and service worker, served at `/s/offline.js` and `/s/sw.js`. pdf.js is copied into `/s/v/` by `vite.config.ts`. |
| `src/locales/pt.ts` | Portuguese strings, keyed by the English text. A test fails on a missing entry. |
| `tests/` | Vitest suites. |

**Database tables**: `artists`, `events` (one row per band per night; `night_id` groups a night), `memories`, `attachments` (the files themselves are in R2), `albums`, `shares`, `app_meta`.

Good to know:
- Bootstrap (`/api/bootstrap`) leaves out file bytes and album covers; covers are served from `/api/albums/:id/cover`.
- Writes that touch many rows go through D1 batches (one query each on the Workers Free plan).
- Stored files are removed after the database rows, so a failure leaves a stray file, never a dangling record.

## Backups

*Archive* exports a `.zip` (data plus every uploaded file) or a `.json` (data only; the files in R2 are not in it). Import is safe to repeat: anything already present is skipped.

## Security notes

- Everything except `/s/<token>` is behind Cloudflare Access, and the Worker verifies `Cf-Access-Jwt-Assertion` (issuer, audience, signature) with `jose`. It never trusts an email header.
- Share pages are `noindex`, send no referrer, run under a strict content security policy, and only expose the files chosen when the link was made.
- Unexpected server errors are logged, not shown: the browser gets a generic message so database details do not leak.
- Do not expose a `workers.dev` hostname or any other unprotected route in production.
