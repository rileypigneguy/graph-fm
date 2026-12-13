# Graph FM

Graph FM turns a Last.fm listening history into an interactive analytics studio. Enter a Last.fm username and explore artist and genre rankings, listening trends over time, milestones and the connections between artists.

**Live demo:** [graph-fm.vercel.app](https://graph-fm.vercel.app)

## Features

- Artist and genre rankings, with movement shown between periods
- Listening trends and milestones over a chosen date range
- An artist connection cloud built from Last.fm tags
- Snapshots saved in the browser with IndexedDB, so nothing is stored on the server

## Tech

- Frontend: plain JavaScript, HTML and CSS, with D3 for the charts
- Backend: a small Node.js server locally, and Vercel Functions in production, which keep the Last.fm API key server-side

## Run it locally

Requirements: Node.js 20 or 22, and a free [Last.fm API key](https://www.last.fm/api/account/create).

```bash
cp .env.example .env    # add your Last.fm API key
npm install
npm start               # opens on http://127.0.0.1:3000
```

## History

This is the third version. The first, a Python and Streamlit app, is at [graph-fm-v1-streamlit](https://github.com/rileypigneguy/graph-fm-v1-streamlit).

## Deploy and privacy

In production the frontend is served from `public/` and Last.fm requests go through the Vercel Functions in `api/`. Set `API_KEY` as a server-side environment variable in Vercel; it is never sent to the browser or committed. Listening snapshots stay in the visitor's browser, and request logs leave out usernames and dates.
