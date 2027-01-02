# ts-mono

TypeScript monorepo sharing code between inspect_ai, inspect_scout, inspect_sentinel, vs code extension, etc.

## Documentation

Design docs describe how things work today; consult them when working in the
relevant area. Delete or update a plan once it ships, rather than leaving its
checklist behind. Git history keeps the original.

- [Viewer startup/data-layer domain ownership](apps/inspect/design/domain-ownership.md) (inspect)
- [Route ownership and VS Code restoration](design/route-state-ownership.md) (both apps)
- [Content rendering policy for untrusted model output](apps/inspect/design/content-rendering.md) (inspect)
- [SamplesView descriptor](design/samples-view.md) (inspect samples list)
- [VirtualList: scaled scrolling, live-follow, restoration](design/virtual-list.md) (packages/react)
- [ZIP reader resource bounds](apps/inspect/design/zip-reader.md) (inspect)
- [Scanner view glob matching](docs/scanner-view-globs.md) (scout)
- [Static bundle format](docs/static-bundle-format.md) (scout static bundles; contract with the bundler)
- [DB-backed listing queries](design/db-backed-listing-plan.md) (inspect; in-progress plan)
- [Remaining effect debt](apps/inspect/design/useeffect-audit.md) (inspect)
- [Frontend testing: integration tests + MSW](apps/scout/design/front-end-testing.md) (scout)
- [React Query patterns: queryOptions, skipToken](apps/scout/design/react-query.md) (scout)

## Conventions

- **Consumed via git submodule** — see [submodule-guide.md](docs/submodule-guide.md)
  for setup, sync, and development workflows in parent repos
- **Turbo owns orchestration** — workspace scripts are single-concern leaf
  commands. See [scripts.md](docs/scripts.md) for details
- **pnpm only** — never npm or yarn
- **Workspace deps**: `"workspace:*"` protocol
- **`@tsmono/util`**: barrel export — import from the package, not individual files
- **`@tsmono/react` is declared side-effect free**: a module imported only for
  what it does on load must be listed in its `package.json` `sideEffects`
- **Tooling defaults are fully strict** — new packages get strictest rules

## Before you push

Run `pnpm check` from the repo root before every push or PR. It runs the
deterministic gates CI runs — manypkg, suppressions ledger, lint,
typecheck, format — so CI doesn't false-start on failures you could have
caught locally. If you changed code, also run `pnpm test`, and run
`pnpm build` too: lint misses some React Compiler bail-outs that fail it.

## Code Style — Type Safety

  Value type safety; avoid casts. `as` (and especially `as unknown as`)
  silences exactly the errors the compiler exists to catch — in tests and
  mock data too. Instead:
  - Build fixtures that genuinely satisfy the real types
  - When a function truly takes untrusted input (e.g. persisted state),
    type the parameter `unknown` and narrow with a type guard — don't cast
    the test data to lie about it
  - A cast is a last resort for boundaries TypeScript can't express, with
    a comment saying why

  **This is lint-enforced.** `@typescript-eslint/no-unsafe-type-assertion`
  errors on every assertion that isn't a provably-safe widening — narrowing
  (`raw as Event`), sideways, and every `as unknown as T` — and
  `consistent-type-assertions` rejects `{ ... } as T` object literals, where
  `satisfies T` checks the literal instead of asserting over it. Neither has
  an autofix; the fix is a type guard, a discriminant check, a real fixture,
  or `satisfies`.

  **Non-null assertions are lint-banned in production code**
  (`@typescript-eslint/no-non-null-assertion`; tests and e2e specs are
  exempt). With `noUncheckedIndexedAccess` on, most `!`s silence an index
  read. Restructure so the value is known instead: `for...of` rather than
  an index loop, destructuring after a length check, `at(-1)` held in a
  local, the result of `Map.get` rather than `has` then `get!`. Where a
  real invariant holds that the types can't express (a binary search
  within bounds, a key set a few lines up), call `expectDefined(value,
  what)` from `@tsmono/util`, which throws naming `what`. Never swap a `!`
  for a cast.

  A cast that is genuinely a boundary keeps an
  `eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion --`
  directive naming the boundary (see the normalizer's `boundary lift (#555)`
  directives for the pattern). There is no repo-wide backlog to add to: the
  ~80 directives that remain each name a distinct surface. When the same
  cast would repeat across an untyped boundary, funnel it through one
  documented helper rather than per call site (see `asResponse` in the
  view-server client, `arrowCells.ts` and `formEvents.ts` in scout).

  **Parsed data is normalized at the boundary (#555).** Eval-log and
  journal JSON is written by many inspect_ai versions: old files omit
  fields the generated types declare required (pydantic fills them at
  read time on the Python side). Every raw parse of such data must run
  through `@tsmono/inspect-common/normalize` (`normalizeEvalSample`,
  `normalizeEvents`, `normalizeEvalSpec`, `normalizeSampleSummary`, ...) —
  the chokepoints in `remoteLogFile.ts` (samples and summaries),
  `resolveSample`, `static-http/fetch.ts`, the pending-samples transport,
  and the scout event ingestion already do. Downstream of those, trust the
  types: no defensive `?.` on normalized data. When a new
  required-with-default field lands in the schema, add the matching fill to
  the normalizer (mirroring pydantic's default), not a guard at the read
  site.

  Surfaces NOT yet normalized still carry `#555` suppressions and keep
  their guards: API responses and persisted webview/store state. Do not
  remove those guards until their boundary normalizes; the suppression
  comment names the surface.

## Code Style — Void-Returning Handlers

  A function whose contract is to return void and that handles its own
  errors should be declared `(): void`, not `async`/`Promise<void>`. Do
  the async work and its error handling inside the function (a promise
  chain ending in `.catch`, or an inner async function whose rejection
  the sync wrapper catches) so it can never reject to the caller. Do not
  return a promise the caller is expected to drop.

  - Call sites stay clean (`onClick={handleSave}`, `setInterval(poll, ...)`)
    with no `() => void handleSave()` wrapper and no
    `no-floating-promises` suppression.
  - `no-floating-promises` runs with `ignoreVoid: false` here, so a
    `void`-prefixed drop is deliberately not an accepted escape.
  - Keep a function `async` only when some caller genuinely awaits it;
    a fire-and-forget call site then carries a reasoned suppression
    naming that caller (see the `_throttledUpdateDbStats` directive in
    `fetchEngine.ts`).

## Suppression gate

- Do NOT suppress lint or type errors. Fix the code. See
  [CONTRIBUTING.md](CONTRIBUTING.md); a deterministic gate enforces this
  (`pnpm suppressions:check` against `suppressions.json`). Maintainers
  reject suppressions that just make an error go away.
- In the rare case a suppression is correct (`@ts-ignore` and
  `@ts-nocheck` are banned outright), it requires both: an explicit
  `-- reason` in the comment, and `pnpm suppressions:update` to record it
  in `suppressions.json`.
- Every new suppression requires human maintainer approval of the
  `suppressions.json` diff; expect the PR to be blocked until then, and
  say in the PR description why no fix is possible.
- If the `suppressions` CI check fails, never hand-edit the ledger to make
  it pass. Run `pnpm suppressions:update` so the change shows in the
  ledger diff.

## Code Style — React Compiler & Memoization

  **React Compiler is enabled** in both apps' vite builds (SWC
  `reactCompiler`, see #536). It auto-memoizes components and hooks, so
  manual memoization is dead weight in new code:

  - Do NOT write `useMemo`, `useCallback`, or `React.memo` for
    performance. Write plain functions and values; the compiler inserts
    memoization finer-grained than hand-written deps arrays.
  - Much existing code predates the compiler and memoizes everything —
    do not copy that style into new code.
  - The remaining legitimate use is referential identity as a
    *correctness* requirement TypeScript/compiler can't see (e.g. a
    render-time cache like `useKeyedMemo`/`useStableValue`, marked
    `"use no memo"`). Those carry a comment saying why.
  - A component or hook the compiler can't compile fails the vite build
    and the dev server (`panicThreshold: "all_errors"`). Fix the cause,
    or, when staying uncompiled is deliberate, make `"use no memo"` the
    first statement of the function body (a file-level directive still
    fails) with a comment saying why. The `react-hooks` ESLint rules
    ignore the directive, so the site keeps its reasoned disable too.
  - In an opted-out function, existing manual memoization is
    load-bearing. Don't bulk-strip `useMemo`/`useCallback` from code you
    aren't otherwise changing.
  - Unsupported syntax anywhere in a component/hook body fails the
    whole function, and so the build — keep gnarly imperative code (`try/finally`,
    mutation-heavy loops, `for await`) in module-level helpers instead
    of inline in the component.
  - Vitest runs uncompiled code (the SWC plugin is vite-only); only e2e
    and the real apps exercise compiled output.

## Code Style — Effects

  **Raw `useEffect`/`useLayoutEffect` is lint-banned**
  (`tsmono/no-raw-use-effect`). A raw effect makes the reader reconstruct
  timing, deps, and cleanup to learn what it is for; a hook named for the
  scenario states it. Instead:

  - **Reach for a named hook from `@tsmono/react/hooks`.** The scenario →
    hook mapping: DOM events → `useEventListener`; dismiss-on-outside-press
    → `useOnClickOutside`; timers → `useInterval` / `useTimeout` /
    `useRafThrottle`; one-time mount setup/teardown → `useMountEffect`;
    unmount-only cleanup → `useUnmount`; "mirror the latest value into a
    ref" → `useLatestRef`; "remember a route param / derived value in an
    external store" → `useMirrorToStore`; "scroll a list to its selected
    row once it exists" → `useRevealSelection`; "keep a search param in step with
    app-owned state so links reproduce it" → `useSearchParamSync`; element
    size → `useResizeObserver` / `useElementHeight`; document title → `useDocumentTitle`; debounce →
    `useDebouncedCallback`; scroll tracking → `useScrollDirection` /
    `useScrollTrack` / `useStatefulScrollPosition`; "re-check the DOM
    against state any render can change" → `useAfterEveryRender`.
  - **Most effects shouldn't become a hook at all.** Setting state in
    response to a prop/state change is the anti-pattern from
    [react.dev/learn/you-might-not-need-an-effect](https://react.dev/learn/you-might-not-need-an-effect):
    derive the value during render, reset with a `key`, or move the logic
    into the event handler. Data fetching belongs in React Query, not an
    effect.
  - **The one place raw effects are allowed** is the wrapper
    implementations themselves, `packages/react/src/hooks/**`. A genuinely
    new effect scenario gets a new named hook there (with tests), not a
    suppression at the call site.
  - Existing call sites were baselined with
    `eslint-disable-next-line tsmono/no-raw-use-effect -- baselined ...`
    suppressions. When you touch one, prefer migrating it to a named hook
    or derived state and deleting the suppression; never copy the
    suppression pattern into new code.

## Code Style — Comments                                                       
                                                                                
  Add comments only for non-obvious decisions:                                  
  - WHY a choice was made (not WHAT the code does)                              
  - Hidden constraints, performance tradeoffs, or known gotchas                 
  - Workarounds for specific bugs                        
                                                                                
  Skip comments that narrate the code. Good names already say what.             
  No multi-line comment blocks; no "this function does X" headers — use         
  docstrings only on public APIs.

## Testing

- Test observable behavior, not implementation details — tests shouldn't
  break on refactors or minor DOM restructuring
- Don't test what the type system already enforces
- Prefer integration tests over heavily-mocked unit tests; mock at the
  network level (MSW), not internal modules — see
  [front-end-testing.md](apps/scout/design/front-end-testing.md)
- Tests must be isolated and deterministic; no shared mutable state or
  order dependencies
- **Fixture placement**: builders for a package's public types live in that
  package's testing subpath export — `@tsmono/inspect-common/testing`,
  `@tsmono/react/testing`, `@tsmono/inspect-components/transcript/test-helpers`.
  Builders for app-private types stay in the app (e.g.
  `apps/scout/src/test/objectFactories.ts`,
  `apps/inspect/src/log_data/testFixtures.ts`). Thin test-local wrappers
  that parameterize a shared builder (fixed timestamps, positional args)
  are fine; a test file re-declaring the field list of a shared type is
  the sign the builder belongs upstream. Production code never imports
  from a testing export.

## Testing — E2E

E2E (Playwright) tests guard user journeys and regressions only a real
browser catches: routing, focus, scroll, layout, real workers,
cross-component wiring. Verify your change however suits it; keep an e2e
test only when it would catch a plausible future regression.

- **Logic lives in vitest.** A case a unit test can express (a glob table,
  a formatter, a filter predicate) is tested there; e2e covers how it
  reaches the screen, once.
- **Assert behavior, not copy or styling.** Pin a label, product default or
  CSS value (`cursor`, fills, class names) only when that value *is* the
  behavior. Locate by role, aria state (`aria-sort`, `aria-current`,
  `aria-expanded`) and visible text rather than hashed CSS-module classes.
- **Shared components get e2e coverage once, in inspect.** Scout's specs
  cover its own data path (in-memory message rows, its routes) and
  scout-only views.
- **The test name is a contract.** If it says "in order", "collapsed",
  "numbered" or "highlighted", assert exactly that, or rename the test.
- **Every assertion can fail.** Break the feature once and watch the test
  go red. Short `getByText` strings are case-insensitive substring matches
  ("C" matches "Score") — use `exact: true`, a role, or a scoped container.
  Wait for the loaded state before asserting an absence (`toHaveCount(0)`
  passes before anything mounts). Assertions run unconditionally;
  `eslint-plugin-playwright` rejects conditionals in test bodies.
- **Extend before adding.** When a neighbouring test already runs your
  steps as its opening, add your assertions to it.
- **Migration baselines are temporary.** Fold them into the normal specs or
  delete them in the PR that completes the migration.

## Pull Requests

- **Tests run.** Before opening any PR, run the tests that cover your
  change. CI runs every suite here; `.github/workflows/ci.yaml` defines
  what it runs. The PR description must name the runs you did locally
  and give their results. A PR without that statement is not ready for
  review.
- For changes that affect UI appearance (styles, layout, theming, CSS
  refactors), include before/after screenshots in the PR description —
  both light and dark themes when the change touches themed surfaces.
  A visual diff catches regressions review of the CSS alone won't.
- Upload the screenshots yourself with `gh` ≥ 2.101 rather than leaving
  them for a human to attach: pass each file with `--attach` on
  `gh pr create`, `gh pr edit` or `gh pr comment`, and reference it in
  the body as `![Before, dark](./before-dark.png)`. gh rewrites each
  reference whose path matches an `--attach` argument to the uploaded
  asset's URL, and appends attachments the body does not reference.
  Keep the images out of the commit.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

## Reviewing other people's pull requests

Unless a maintainer asked for your review, submit any review on someone else's pull request as a **Comment**, never **Approve** or **Request changes**. In this repository those are maintainer decisions: a non-maintainer's verdict doesn't count toward merging and misleads the author about where their PR stands. Put any confirmation or concern in the comment text, and say that you are an AI agent and not a maintainer. This does not apply to agents acting for project maintainers.
