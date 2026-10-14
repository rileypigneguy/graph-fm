# Graph FM

Graph FM turns a Last.fm listening history into an interactive analytics studio. Explore artist and genre rankings, listening trends, milestones, and artist connections from one saved snapshot.

## Requirements

- Node.js 20.x or 22.x
- A Last.fm API key

## Run locally

1. Copy `.env.example` to `.env` and add your Last.fm API key.
2. Install dependencies with `npm install`.
3. Start the app with `npm start`.
4. Open the local address printed by the server. The default is `http://127.0.0.1:3000`.

Set `PORT` or `HOST` in `.env` to change the address. The default host is loopback, so the app is available only on the computer running it.

## Deploy to Vercel

The frontend is served from `public/`, and the Last.fm API is handled by a Vercel Function in `api/`. Add `API_KEY` as a Production environment variable in the Vercel project before deploying. Keep it server-side; do not add it to frontend files or commit it.

The API does not have user sign-in. Enable Vercel access protection before sharing the deployment publicly, especially because requests to the API use the configured Last.fm key.

## Data and privacy

Graph FM requests Last.fm data through the local Node server. Listening snapshots and artist tags are saved in the browser with IndexedDB; the server does not keep a dataset. Request logs include the HTTP method and route, but omit query parameters such as usernames and dates. Keep the API key in `.env`, which is ignored by Git.

The server has no user sign-in. Keep it on loopback for personal use. If you expose it through a network or host it publicly, put it behind HTTPS and access controls first.

## Commands

- `npm start` — run the app
- `npm run check` — check the server file for syntax errors
