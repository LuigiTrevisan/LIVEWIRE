# LIVEWIRE — Personal Concert Archive

A private, mobile-first concert bucket list and show archive. React + Vite + TypeScript frontend with a custom CSS design system, Cloudflare Worker API, D1 database, R2 media bucket, and Cloudflare Access authentication.

## What's included
- Dashboard with live counts and next-show panel
- Artist library seeded with the 52 artists from the supplied list
- Artist statuses: `want`, `ticketed`, `attended`
- Individual concert records, separate from artists
- Add artist / add concert flows
- Change artist status and mark a concert attended
- Five ticket-purchased concert records: A Perfect Circle, Acid King, Fresno, Maneva, Alice In Chains
- Event dates and venues are intentionally blank until confirmed from the actual tickets; no concert date is inferred from the date tickets were purchased
- Local development uses browser localStorage; deployed app uses D1
- Cloudflare Access JWT verification for production API requests

## UX notes (v0.2)

- **Shows are sorted by phase**: Upcoming (nearest first), Date to confirm, History (newest first). Logic lives in `src/shows.ts` and is unit-tested.
- **One bill, one night**: shows sharing a date plus tour/venue are grouped on screen, and the headliner (the band named in the tour) leads. Each band keeps its own ticket, rating and notes. Use "Add another band to this night" in a show's menu to log the next act without retyping.
- **Log form**: starts empty; ticket status follows the date until you pick one; venue autofills city/state/country from your history; rating/review/setlist only appear for past shows; the submit button is sticky.
- **Bands follow the bill.** Every band in a show's "Also on the bill" is added to The Bands if missing (as *On the list*) and takes the show's ticket status: *Ticket secured* when you have a ticket, *Seen live* when attended. Editing the show back to "No ticket" or deleting it releases them to their original status. A status you set by hand, or one higher than any show explains (e.g. *Seen live* with no show record), is never downgraded. The rules are one pure function (`planStatusSync` in `src/status.ts`), shared by the Worker and the localStorage API and covered by `tests/lineup.test.ts`.
- **Add a band from the log form**: type a name in the Band field and choose "Add new band". It is created, with an optional genre, when the show is saved.
- Dates use the *local* calendar day (`today()` in `src/format.ts`). `toISOString()` is UTC and flipped to "tomorrow" at 21:00 in Brazil.
- Smallest text is 11px; touch targets are at least 40px.

## Local development

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

On localhost the app uses localStorage, so you can test the UI without provisioning Cloudflare resources. The initial data is seeded automatically. Reset the demo by clearing the `livewire-demo-v1` localStorage key.

To test the D1-backed Worker locally instead, configure a local D1 database in `wrangler.jsonc`, run the migration, and use the Cloudflare Vite plugin's Worker environment. See Cloudflare's current React + Vite guide: https://developers.cloudflare.com/workers/framework-guides/web-apps/react/

## Cloudflare setup

1. Create a D1 database named `livewire-db` and replace `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc` with its ID.
2. Create an R2 bucket named `livewire-media`.
3. Apply all pending migrations: `npm run db:remote` (or `npm run db:migrate:remote`). For local D1, use `npm run db:local`.
4. Configure Cloudflare Access to protect the app's custom domain (including `/api/*`). Use an allow policy for your own email identity.
5. Set Worker secrets/vars:
   - `ACCESS_TEAM_DOMAIN`: your Access team issuer, e.g. `https://example.cloudflareaccess.com`
   - `ACCESS_AUD`: the Access application's AUD tag

   Set them with `npx wrangler secret put ACCESS_TEAM_DOMAIN` and `npx wrangler secret put ACCESS_AUD`.
6. Attach your custom domain to the Worker. Disable the `workers.dev` route in production so the app cannot be reached outside the Access-protected hostname.
7. Deploy: `npm run deploy`.

Cloudflare Access JWTs are verified in the Worker against the Access JWKS, issuer, and audience. The browser never receives D1 or R2 credentials.

## Automatic deploys

Pushing to `main` runs the typecheck, tests and build, then applies pending D1 migrations and deploys the Worker, in that order. If any check fails, nothing is deployed. The same pipeline can be started by hand from GitHub: Actions > Verify LIVEWIRE > Run workflow (on `main`).

One-time setup:

1. In the Cloudflare dashboard, create an API token (My Profile > API Tokens > Create Token) from the "Edit Cloudflare Workers" template, then add the permission Account > D1 > Edit. Limit it to your account.
2. Copy your Account ID from the dashboard (Workers & Pages overview).
3. In the GitHub repository, open Settings > Secrets and variables > Actions and add two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Optional: Settings > Environments > `production` > Required reviewers. Add yourself to approve each deploy by hand.

Until both secrets exist the deploy job skips itself and the checks still run. `npm run deploy` and `npm run db:remote` keep working from your own machine.

## Database model

- `artists`: canonical artist record and bucket-list status
- `events`: individual show instances, ticket state, location, ticket URL, travel notes, rating and review
- `memories`: notes attached to an event

The database schema is maintained through the ordered migrations in `migrations/` (currently `0001` through `0005`). Always use the migration commands; do not execute only `0001_init.sql` against an existing database. The Worker seeds the initial artists and ticketed events into an empty database on first API access.

## Current limitations / next build

- Event dates and venues for Acid King, Fresno, Maneva and Alice In Chains need confirmation from ticket receipts before filling them in.
- Archive JSON backups include artists, status provenance, shows and memories. R2 attachment files are not embedded in JSON backups; keep this in mind when moving or restoring the archive.
- The app uses a simple one-owner Access policy rather than an in-app user-management system.

## Security notes

Protect the full custom domain with Cloudflare Access. The Worker verifies `Cf-Access-Jwt-Assertion` using `jose`; it does not treat an arbitrary email header as authentication. Do not expose a `workers.dev` hostname or an alternate unprotected route in production.
