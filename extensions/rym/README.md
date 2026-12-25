# LIVEWIRE · RYM charts

A userscript that keeps the Rate Your Music chart pages you open in LIVEWIRE. The album coach reads
them back as its must-listen pool (`GET /api/coach/canon`).

## What it does

- On any `rateyourmusic.com/charts/…` page it reads the albums already on your screen (rank, artist,
  title, release date, type, genres, average, number of ratings and reviews, the Spotify album) and
  sends them to `POST /api/ext/rym`, with the chart's HTML so LIVEWIRE can read it again later.
- A panel in the corner says what was saved and how many pages of that chart LIVEWIRE has.
- **Open pages N–M** opens up to 10 of the chart's following pages that aren't saved yet, in
  background tabs, like middle-clicking them. Each of those tabs saves itself and opens nothing more.
- It makes no requests to RYM.

## Install

1. Install Tampermonkey (or Violentmonkey) in Chrome.
2. Open `livewire-rym.user.js` from this folder and let Tampermonkey install it.
3. Tampermonkey menu → **LIVEWIRE key**: paste the Client ID and Secret of the same Cloudflare Access
   service token the Spotify extension uses. The key opens `/api/ext/` and nothing else.
4. Open a chart. The panel should say "page 1 saved".

## The coach's side

`GET /api/coach/canon` (coach key) returns one album per RYM release, across every chart it was seen
on, best first. Parameters: `genre`, `descriptor` (e.g. `atmospheric`, `concept album`), `from`, `to`, `chart` (part of a chart address, e.g.
`loc:brazil`), `mine=hide` (leave out what's on your lists), `min_ratings`, `limit` (500 at most).
