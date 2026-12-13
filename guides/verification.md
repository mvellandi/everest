# Verification

This document describes how the UX workspace verifies appearance and behavior. `AGENTS.md` lists the commands to run for each change.

Terms:

- **Message log**: the Effect UI `MessageLog` service. Each component instance records entries to it, such as `Update`, `CommandStarted`, `CommandEnded`, `Failed`, and `LayerFailed`.
- **Settled** means the page shows no loading marker, the log shows no Command run, Layer build, or waiting query result, and the log is quiet.
- **Baseline**: the screenshots of a reference git ref that a visual comparison uses.

## Layout

| Path | Contents |
| --- | --- |
| `tests/unit/` | Vitest: `Play`, `Story`, and `Scene` tests, and fixture data tests. Command: `npm test`. |
| `tests/previews/` | Playwright journeys on the development server. Command: `npm run test:previews`. |
| `tests/visual/` | Playwright screenshot comparison, its summary reporter, and `screenshot.css`, which hides development controls and scrollbars. Command: `npm run test:visual`. |
| `tests/production/` | Playwright checks of the production build. Command: `npm run test:previews:production`. |
| `playwright.config.ts` | The development preview suite starts Vite on port 4174. Set `PREVIEW_PORT` to use another port, for example in a second worktree. |
| `tests/support/` | Code shared by the Playwright suites: `browser.ts` with `test`, `expect`, and `waitForSettled`. `no-network.ts` makes every unit test fail that calls a host other than the loopback interface, so tests never start an agent. |
| `scripts/` | `visual-baseline.mjs` (baseline from a git ref), and `list-previews.mjs` (named preview paths). |
| `specs/` | The review queue's job protocol and its tests (`README.md`). Logic tools are test oracles: the code never imports one, and the only interface is the trace format in `README.md`. `traces/job-protocol.json` holds traces that `tests/unit/job-protocol-replay.test.ts` replays against the real queue and git. `quint/` holds the current oracle: `npm run spec:check` (simulation), `npm run spec:check -- verify` (exhaustive bounded check with Apalache; needs the Java from `mise.toml`), and `npm run spec:traces` (regenerates the traces after a model change). |
| `src/workspace/` | Development tools: the launcher, the experience registry (`experiences.dev.ts`), the review board (`review/`, with the map in `review/map/`), and the workspace bridge (`bridge.dev.ts`). |
| `src/<app>/manifest.dev.ts`, `src/<app>/variants.dev.ts` | Each app's variants and named previews. They stay with the app. |
| `src/data/` | Fixture data: schemas (`domain.ts`), Query services and fixture Layers (`club-fixtures.ts`, `twitter-fixtures.ts`), Club Web JSON (`fixtures/`), and Club Web scenario names (`scenarios.ts`). A variant that has its own fixture JSON or scenario names keeps them in its variant files. The `scenario` query parameter selects a scenario. |
| `*.config.ts` | `playwright.config.ts` (previews), `playwright.visual.config.ts`, `playwright.production.config.ts`, and `vitest.config.ts`. |
| `.visual-baseline/`, `test-results/` | Generated output. Not committed. |

## Tool roles

| Need | Tool |
| --- | --- |
| Appearance does not change unexpectedly | `npm run test:visual` (Playwright `toHaveScreenshot`) with the settled signal |
| Behavior of flows and components | `Play`, `Story`, and `Scene` tests in `tests/unit/` |
| Behavior and failures in the real browser | Preview tests with the message log failure check |
| The job protocol keeps its invariants under any order of steps | `npm run spec:check`; each mutant module must fail |
| The queue and git behave as the protocol model says | `tests/unit/job-protocol-replay.test.ts` (in `npm test`) |
| Effect coding defects, such as an Effect that is never run | `@effect/tsgo` diagnostics in `npm run typecheck` |
| Focused interaction question | T3 browser tools |
| Wrong component, wrong state, or a Command that does not end | Effect UI DevTools overlay, or its MCP tools |
| Layout shift or slow interaction | Chrome DevTools MCP performance trace |

## Runtime signals

1. In development, `src/workspace/bridge.dev.ts` keeps the last 2,000 message log entries of each page in `window.workspaceBridge.log`. It also sends them to Effect UI DevTools. Production builds keep the default no-op log.
2. The `test` function in `tests/support/browser.ts` fails a browser test when any frame's log holds a `Failed` or `LayerFailed` entry.
3. `waitForSettled(page)` checks the message log and the DOM in each frame. It detects initial loads through `.loading-grid`, `.rr-loading`, `[aria-busy="true"]`, and status text that starts with “Loading”. For builds without the message log, it also waits for the DOM to stay unchanged for 300 ms.
4. During `vite dev`, the DevTools MCP server runs at `http://127.0.0.1:4774/mcp`, and `.mcp.json` registers it. Each top-level page and each review board frame is one session. The map has one frame per named preview. If the port is taken, Vite continues without the server. The Playwright servers set `EVEREST_DEVTOOLS=off` and start no DevTools server, so they do not take the port from `npm run dev`.

## Visual comparison

1. `npm run test:visual:baseline -- <ref>` checks out the ref in a temporary worktree, serves it with its own dependencies, and writes its screenshots to `.visual-baseline/`. `baseline.json` records the ref and SHA.
2. `npm run test:visual` captures every named preview at 390 px and 1440 px, the open directory filter, and the open phone navigation. It hides development controls and scrollbars. Without scrollbars, the macOS scrollbar mode (overlay or classic) does not change the layout width.
3. The run writes `test-results/visual-summary.json`. Each changed screenshot has its preview URL, sizes, changed pixel count, and changed regions. Each region has a review image in `test-results/visual-review/` that shows the baseline, the current screenshot, and the changed pixels in magenta.
4. When the page height changes, content below the first changed row can be shifted, not changed. The summary notes this.
5. `npm run previews:list` prints the path of every named preview as JSON.

## Constraints and risks

- Effect UI (`effect/ui`), its kit (`effect/ui/kit`), and `@effect/ui-devtools` are experimental. Pin the packages listed in `AGENTS.md` to the same release.
- The settled check reads the waiting flag under the private type key of query snapshots in the log. The review board uses the Wire entry format and `Story.fromLog` from `effect/ui/testing`. Check these unstable APIs when the Effect release changes.
- Keep test assertions on entry `_tag`, Message `_tag`, and Model fields, not on full entries.
- `@effect/tsgo` is before version 1.0. Its diagnostics can change between versions.
- Screenshots use Chromium on one machine. Fonts render differently on other machines and browsers, so create the baseline and the comparison on the same machine.
