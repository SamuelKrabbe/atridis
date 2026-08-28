# TCC — Frontend

React 19 + TypeScript + Chakra UI 3, built with Vite. Single page, tab-switched, no router.

See the [root README](../README.md) for the problem description, the solver pipeline, and how
to run the whole stack with `./run.sh`.

## Layout

```text
src/
├── App.tsx           single page, switches between tabs
├── DataContext.tsx   shared state across tabs
├── main.tsx          entry point
├── components/       shared widgets; results/ holds the report tables and charts
├── pages/            one per tab
├── hooks/
├── theme/
├── types/
├── utils/
└── assets/
```

`@` is aliased to `src/`.

## Solver run

`SolverSetupPage` posts the five sheets to `/api/solve`, gets a `job_id` back and polls
`/api/solve/status/{job_id}` once a second — often enough that a stage boundary never sits
stale on screen, while `SolveProgress` interpolates the bar between polls and gives each
objective a band of its own. The same component carries the skip and abort buttons, which
post to the job's control endpoints; see [Solving](../README.md#solving) for what the API
does with them.

The job id lives in `sessionStorage`, so reloading the tab picks a running solve back up
instead of losing it.

## Development

```bash
npm install
npm run dev
```

Serves on `http://localhost:8080` — the port is pinned in `vite.config.ts` with
`strictPort`, so startup fails rather than sliding to another port. `/api/*` is proxied to
`VITE_API_PROXY_TARGET`, defaulting to `http://localhost:8000`, with the `/api` prefix
stripped before forwarding.

Set `ANALYZE=true` to add the rollup bundle visualizer to a build; it's opt-in because it
writes `stats.html` and opens a browser.

## Commands

| Command | Does |
| ------- | ---- |
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | `tsc -b` then a production build into `dist/` |
| `npm run lint` | ESLint over the project |
| `npm run preview` | Serve the built `dist/` locally |

`lint` and `build` both run in CI on pull requests and pushes to `main`.

## Production

`Dockerfile` builds `dist/` and serves it from nginx, which also reverse-proxies `/api/` to
the API container (`nginx.conf`). The container listens on port 80; compose publishes it.
