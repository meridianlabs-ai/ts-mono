# Inspect Sentinel Health

React web app showing the health of an Inspect Sentinel server (the
`inspect_sentinel` Python package). The sentinel server serves the built app on
a port of its own, turned on with `--ui-port`: the app at `/`, a JSON API under
`/api/`, and a sign-in page at `/login`. Access is behind the token in
`INSPECT_SENTINEL_UI_TOKEN`. The production build is copied into the
inspect_sentinel package via the
[submodule workflow](../../docs/submodule-guide.md).

For repo setup (corepack, pnpm, install), see the
[root README](../../README.md).

## Development

Run commands from this directory, or from the repo root with
`pnpm <command> --filter=sentinel`:

| Command               | Description                                                              |
| --------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`            | Start the Vite dev server on :5179                                       |
| `pnpm build`          | Build the app (copied into the Python repo when running as a submodule)  |
| `pnpm preview`        | Serve the production build locally                                       |
| `pnpm test`           | Run unit tests (vitest)                                                  |
| `pnpm test:watch`     | Run tests in watch mode                                                  |
| `pnpm lint`           | Lint (`lint:fix` to auto-fix)                                            |
| `pnpm typecheck`      | Type check                                                               |
| `pnpm format`         | Format with Prettier                                                     |
| `pnpm types:generate` | Generate `src/types/generated.ts` from inspect_sentinel's `openapi.json` |

After the Python API changes, run `pnpm types:generate` (submodule mode only) and
commit the updated `src/types/generated.ts`.

## Running against a local server

The dev server proxies `/api`, `/login` and `/health` to a sentinel server,
by default `http://127.0.0.1:8910`. To use a different address, set
`SENTINEL_UI_URL`:

```bash
SENTINEL_UI_URL=http://127.0.0.1:9000 pnpm dev
```

Start the sentinel server with `--ui-port` and `INSPECT_SENTINEL_UI_TOKEN` set,
then open `http://localhost:5179/login` once and sign in with that token. The
session cookie then covers the app at `/`. With no server running, the app
shows an error state.
