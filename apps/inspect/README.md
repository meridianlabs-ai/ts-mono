# Inspect Log Viewer

React app for viewing eval logs produced by
[Inspect AI](https://inspect.aisi.org.uk/). It runs standalone (served by
`inspect view`), against statically hosted log directories, inside the
Inspect VS Code extension, and can be embedded in external applications via
the [`@meridianlabs/log-viewer`](https://www.npmjs.com/package/@meridianlabs/log-viewer)
npm package.

For repo setup (corepack, pnpm, install), see the
[root README](../../README.md).

## Development

Run commands from this directory, or from the repo root with
`pnpm <command> --filter=@meridianlabs/log-viewer` (the root scripts pass the
filter through to `turbo run`, preserving task dependencies — see
[scripts.md](../../docs/scripts.md)):

| Command          | Description                               |
| ---------------- | ----------------------------------------- |
| `pnpm dev`       | Start the Vite dev server on :5173        |
| `pnpm build`     | Build the bundled app                     |
| `pnpm build:lib` | Build the embeddable library into `lib/`  |
| `pnpm test`      | Run unit/integration tests (vitest)       |
| `pnpm e2e`       | Run Playwright e2e tests                  |
| `pnpm check-all` | Type check, lint, format, test, and build |

Built output is not committed; the library is built at publish time
(`prepublishOnly`).

You may optionally set the `VIEW_SERVER_API_URL` environment variable at
build time to use an API server running on a different host.

## Embedding (`@meridianlabs/log-viewer`)

> **Versioning disclaimer**: this package does NOT use semantic versioning.
> The public surface evolves with the host application's needs — expect
> breaking changes in any release and adapt accordingly.

```bash
npm install @meridianlabs/log-viewer
```

The viewer requires its bundled CSS:

```typescript
import "@meridianlabs/log-viewer/styles/index.css";
```

### Example Usage

An embedder installs a per-dir API factory with `setApiFactory` **before**
initializing the store and rendering `<App />`. The viewer resolves the log
directory (from `initialLogDir` or a `?log_dir=` URL param), calls your
factory with it, and renders:

```tsx
import {
    App,
    clientApi,
    createViewServerApi,
    initializeStore,
    setApiFactory,
} from "@meridianlabs/log-viewer";
import type { Capabilities } from "@meridianlabs/log-viewer";

import "@meridianlabs/log-viewer/styles/index.css";

// Install the API factory first — installing after the backend has
// resolved throws.
setApiFactory(
    (logDir) =>
        clientApi(
            createViewServerApi({
                logDir,
                // Optional transport options: apiBaseUrl, headerProvider, customFetch
                apiBaseUrl: "https://mycompany.com/api",
            })
        ),
    "s3://my-bucket/logs" // initialLogDir; omit to require ?log_dir= in the URL
);

const capabilities: Capabilities = {
    downloadFiles: true,
    downloadLogs: false,
    webWorkers: true,
    streamSamples: false,
};
initializeStore(capabilities);

export function MyApp() {
    return <App />;
}
```

To re-point the viewer at a different log directory after boot, call
`setLogRoot(dir)` — it rebuilds the API through the same factory.

### Embedder chrome

If your own UI (rendered as a sibling of `<App />`, not a descendant) calls
the viewer's selection hooks (`useSelectedSampleSummary`,
`useSelectedScores`, `useLogSelection`), wrap that chrome in
`<InspectQueryClientProvider>` so the hooks resolve the viewer's
react-query client, and gate it on `useViewerReady()` — the hooks throw
before the viewer's app config resolves.

See [src/index.ts](src/index.ts) for the full public surface.

### Content-Security-Policy

Logs hold model output, which may be untrusted. Serve the page that embeds
the viewer with a Content-Security-Policy, so that if log content gets past
the viewer's sanitizing it still can't run script or load anything from
another server. The policy is a second layer. Whatever policy the page has,
the viewer itself requests nothing that log content names until the user
clicks.

This policy works with the library as published. Send it as one header
line:

```
Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; style-src-elem 'self'; style-src-attr 'unsafe-inline'; img-src data:; media-src data:; font-src data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

What each source is for:

| Directive         | Sources              | Needed for                                                                                                   |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `script-src`      | `'self'`             | Your bundle, and the chunks the viewer loads on demand (markdown, syntax highlighting, the terminal player). |
| `script-src`      | `'wasm-unsafe-eval'` | The terminal player for human agent sessions runs WebAssembly. JavaScript `eval` stays blocked.              |
| `worker-src`      | `blob:`              | The library inlines its workers (JSON parsing, `.eval` decompression) and starts them from Blob URLs.        |
| `style-src-elem`  | `'self'`             | The stylesheet your bundler emits for `styles/index.css`. CodeMirror's styles need no source.                |
| `style-src-attr`  | `'unsafe-inline'`    | Inline `style` attributes, including MathJax's glyph layout. `<style>` elements stay blocked.                |
| `img-src`         | `data:`              | Icons in the stylesheet, and images in logs.                                                                 |
| `media-src`       | `data:`              | Audio and video in logs.                                                                                     |
| `font-src`        | `data:`              | The stylesheet inlines its fonts.                                                                            |
| `connect-src`     | `'self'`             | The log API. Add the origin of `apiBaseUrl`, or of the log store, if it isn't the page's.                    |
| `frame-ancestors` | `'none'`             | Stops other sites framing the viewer. Set it to suit your app. Browsers ignore it in a `<meta>` policy.      |

The policy covers the whole page, so add the sources your own UI needs. If
you serve your bundle from another origin, list that origin in `script-src`
and `style-src-elem` instead of `'self'`. The viewer needs no remote origin
in `img-src`, `media-src` or `font-src`. Keep them out where you can: those
are how log content would reach another server.

Bundler dev servers usually inject scripts and styles inline, which this
policy blocks. Apply it to production builds.

`inspect view` sends a policy built from the same directives. It differs
where the app build differs from the library:

- `worker-src 'self'` and `font-src 'self'`: the app serves its workers and
  fonts as files.
- `img-src 'self' data:`: the app also loads its own favicon.
- `script-src` adds a `'sha256-…'` hash for each inline script in the app's
  `index.html` (its theme setup). The library adds no inline script.
- It always sends `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
