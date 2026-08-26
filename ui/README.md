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
├── components/
├── pages/
├── hooks/
├── theme/
├── types/
├── utils/
└── assets/
```

`@` is aliased to `src/`.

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
