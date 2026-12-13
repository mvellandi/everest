# DEVELOPMENT INSTRUCTIONS

Do not preserve backward compatibility.
Choose the simplest implementation that fully meets the current requirements.
Prefer established, well-maintained libraries over custom implementations.

## Dependency references

For questions about libraries, first check `/Users/mvellandi/PROJECTS/side/dependency-reference/catalog.json` for a matching package. For a listed package, consult the local references and the project's installed version. Check versions: upstream source snapshots can differ from the installed package. If the catalog has no match, the files are unavailable, or the local material does not answer the question, use Context7. Use current external documentation when the question requires information newer than the local snapshot.

## UX workspace

1. Plans, decisions, next steps, and product direction are private. They are in the `everest-plans` directory next to the main checkout, if it exists. The main checkout is the parent of `git rev-parse --path-format=absolute --git-common-dir`. `README.md` in that directory maps it: plan, decisions, product, domain assessments, roles, research, and history. Record new plans and decisions there, not in this repository.
   Read `product/direction.md` and `product/architecture-principles.md` in that directory before changing an app boundary.
2. For an app with a variant registry, define each design and its named previews in `src/<app>/variants/<id>/variant.ts`. Follow the app’s contract. Register the variant once in `variants.dev.ts`. Add journey coverage under `tests/previews/`. Change the production default only when requested.
3. Use the document query parameter `variant` to select a design. Use `scenario` for fixture-backed states. Use the normal route and filters for states they already represent. Verify each named preview URL in a fresh tab.
4. For parallel T3 work, give each implementer one variant directory and a review journey. Assign registry integration and the final `docs/` build to one owner.
5. `guides/verification.md` lists where each verification file is and which tool to use for each need. Run `npm run typecheck`, `npm run test`, and `npm run build`. `npm run build` writes `docs/`, which GitHub Pages serves. Commit `docs/` only in a publish commit, immediately before a push. After a check build, discard it with `git restore docs && git clean -fdq docs`. After changing previews, run `npm run test:previews` and `npm run test:previews:production`. Install the test browser once with `npx playwright install chromium`. Hand back the preview URL, the checks performed, and any remaining human review.
6. Before a visual change, run `npm run test:visual:baseline -- <ref>` to create the local baseline from a git ref, for example `main`. After the change, run `npm run test:visual`. Read `test-results/visual-summary.json`. Open the review image of each changed region. Each review image shows the baseline, the current screenshot, and the changed pixels in magenta. Do not commit the baseline.
7. In preview tests, call `waitForSettled(page)` from `tests/support/browser.ts` before a screenshot or an assertion that depends on a Command. Do not use fixed waits.
8. A preview test fails when the Effect UI message log records a `Failed` or `LayerFailed` entry. Fix the cause. Do not remove the check.
9. Run `npm run previews:list` to get the path of every named preview. Run `npm run review:contract` to see what each app and variant supports on the review board. Add `-- --json` for the catalog of apps and inspector controls (what each control writes and when it shows), and `-- --schema` for its JSON Schema. To find the CSS rule that sets a value, run `npm run review:source` (agents only; see "Find where a style is set" in `guides/review-board.md`). Before you add an app or a variant, read "Add an app or a variant to the board" in `guides/review-board.md`.
10. During `vite dev`, the Effect UI DevTools MCP server runs at `http://127.0.0.1:4774/mcp`. Use `find_instances`, `get_state`, `get_chain`, and `wait` to diagnose behavior before you change code.
11. Named roles do review board work and UX research. Read `roles/README.md` in the `everest-plans` directory to choose one. A change to the review board tool (`src/workspace/`) follows `review-board-developer`. A change to a variant, from the board or from an annotation, follows `variant-change-implementer`. A question about how other tools solve a design problem follows `ux-researcher`.
12. Research and reference material is in the private library at `/Users/mvellandi/PROJECTS/library`. It serves every project. Read its `AGENTS.md` and `catalog.json` before research. Save new research there with its `capture` skill.

## RESPONSE INSTRUCTIONS

Use ASD-STE100 Simplified Technical English.
Use established IEEE/ISO/IEC software-engineering terminology where applicable.
Use precise, standardized technical terms. Do not invent synonyms for them.
Use short, direct sentences and the active voice.
Use one instruction per sentence.
Avoid vague words, idioms, metaphors, unnecessary jargon, marketing language, and filler.
Define specialized terms when the intended reader may not know them.
Use numbered steps for procedures.
State assumptions, constraints, risks, and expected results explicitly.

## Effect UI

1. Use Effect services and Layers for data access and side effects. Decode fixtures with Effect Schema.
2. Use Effect UI components for rendering and routing. Use Effect UI Kit for standard controls.
3. Keep a mounted root and its router in the same Effect scope when an application has routes. Dispose the scope during Vite hot updates.
4. Declare the supported shared routes in each Club Web variant manifest. Use the same definitions for navigation and review comparison.
5. Read `node_modules/effect/AGENTS.md`, `node_modules/effect/README.md`, and the relevant source in `node_modules/effect/src/ui/` before adding a component or effect. Consult `node_modules/effect/src/ui/kit/` for control examples.
6. Pin `effect`, `@effect/platform-node`, `@effect/vitest`, and `@effect/ui-devtools` to the same release. Repeat the runtime and browser checks when changing that release.
7. Keep React Email within the Vite email export under `src/email`.
8. Test component behavior with `Story`, `Scene`, and `Play` tests under `tests/unit/`. Keep Playwright for real-browser appearance, focus, and layout.
