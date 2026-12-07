# LIVEWIRE: a private concert log and music library

A mobile-first, single-owner archive of the shows you have been to, the ones you have tickets for, the bands you want to catch, and the CDs on your shelf. React + Vite + TypeScript on the front, a Cloudflare Worker API with D1 (database) and R2 (files) behind it, and Cloudflare Access in front of everything.

It installs as an app (PWA), works offline from its last saved copy, and speaks English and Brazilian Portuguese.

## What it does

**Shows**
- Bands have a status (*on the list*, *ticket secured*, *seen live*) that follows the shows you log. Editing or deleting a show releases the band again; a status you set by hand is never downgraded.
- **One bill, one night.** Shows that share a night (headliner, co-headliners, openers, festival acts) are one night with one record per band, so each band keeps its own ticket, rating, review, tour and setlist. Venue, city and date are kept in step across the night.
- **Tour is per band**, not per night: a co-headliner can be on a different tour than the act it shares the stage with.
- Ratings (1 to 10), reviews, travel notes, ticket price and link, memories, posters, and attachments (JPG, PNG, WebP, PDF up to 12 MB; posters up to 40 MB). PDFs open inside the app.
- **Setlists**: look one up on setlist.fm for the night, or, when the night has none yet (they are written up after a show), see the band's recent shows on the same tour and a *likely setlist* worked out from them. You can always type or edit one by hand, and keep a source link next to it.
- **Share links**: send one show (optionally with chosen files and the ticket link) to someone who has no login. The link is unguessable, read-only, and expires the day after the show (or in a week, if that is less than a day away). The page also saves itself, with its files, on the visitor's phone (its own small service worker, `/s/sw.js`), so tickets open at the venue without a signal until the link expires; turning the link off clears it on their next online visit.
- **The poster is the top of the shared page** when you pick one in the share dialog (the show's own, or any poster from that night): its picture glows behind the page, tilts and shines under a mouse, and opens full screen on tap. Several posters become a swipeable row. Nothing is shared unless you tick it.
- **PDFs open on the shared page itself**, page by page with a Zoom button, so a friend on Android Chrome (which has no PDF viewer) does not get bounced to a download. The viewer and the page are saved for offline use along with the files.

**Music**
- A library of CDs in four lists: *owned*, *to buy*, *to hear*, *heard*, with covers, ratings, price, edition and where you bought it. An album can sit on *to hear* at the same time as *owned* or *to buy* (you can buy a CD before hearing it); owned, to buy and heard never overlap.
- Tap an album to open its sheet: the lists it is on, a 30-second preview of every song (Apple's free iTunes Search API, looked up from your browser by barcode, then by band and title) and a button that opens it in Spotify. Previews are for listening before you buy and always sit next to an "Open in Apple Music" link, as Apple's terms ask.
- Lookups against MusicBrainz run **in the browser**, not the Worker (MusicBrainz rate-limits shared server addresses), and covers come from the Cover Art Archive or your own photo. Add by barcode scan, discography, or a pasted list.

**Overview and stats**: the wall (next show, tickets, bands seen, posters) and a stats page (nights, bands, venues, cities, spend, ratings, most-seen bands, music totals).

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
| `src/` | The app. Pure logic (night planning, status rules, setlists, shares, stats, music) is plain TypeScript with no browser or Worker dependencies. |
| `src/api.ts` | The client API: calls the Worker, or runs the same logic against localStorage in demo mode. |
| `worker/index.ts` | The Worker: Access check, routes, D1 and R2 access, share pages. It imports the same pure logic as the app. |
| `migrations/` | Ordered D1 migrations, `0001` to `0017`. Always apply them with the migration commands, never a single file. |
| `public/sw.js` | The app's service worker: one app-shell cache per build (old builds are deleted), the last saved archive, files and covers. Tickets for shows you still have to go to are fetched ahead of time and never evicted. |
| `src/shareOffline.ts` | The share page's service worker and script (offline copy and the PDF viewer), served by the Worker at `/s/sw.js` and `/s/offline.js`. pdf.js itself is copied into the build by `vite.config.ts` and served at `/s/v/`, so it is public like the page. |
| `src/locales/pt.ts` | Portuguese strings. English text is the key; a test fails if a string used in the app has no entry. |
| `tests/` | Vitest suites for the pure logic and the translations. |

**Database tables**: `artists`, `events` (one row per band per night; `night_id` groups a night), `memories`, `attachments` (the files themselves are in R2), `albums`, `shares`, `app_meta`.

Good to know:
- Bootstrap (`/api/bootstrap`) sends everything except file bytes and album cover pictures; covers are served from `/api/albums/:id/cover` with a version in the address, so the browser keeps each one.
- Writes that touch many rows (imports, renames, status sync) go through D1 batches, since a batch counts as one query against the per-request limit on the Workers Free plan.
- Deleting a show or band removes the database rows first and the stored files after, so a failure can leave a stray file but never a record pointing at a missing one.
- If your Access sign-in expires while the app is open, it says so and offers to reload, instead of reporting that you are offline.

## Backups

*Archive* exports a JSON file with bands, shows, memories, attachment details and the music library (including cover pictures). Import is safe to repeat: anything already present is skipped. **The files in R2 (tickets, PDFs, posters) are not inside the JSON**: keep that in mind when moving or restoring an archive.

## Security notes

- Everything except `/s/<token>` is behind Cloudflare Access, and the Worker verifies `Cf-Access-Jwt-Assertion` (issuer, audience, signature) with `jose`. It never trusts an email header.
- Share pages are `noindex`, send no referrer, run under a strict content security policy, and only expose the files chosen when the link was made.
- Unexpected server errors are logged, not shown: the browser gets a generic message so database details do not leak.
- Do not expose a `workers.dev` hostname or any other unprotected route in production.
