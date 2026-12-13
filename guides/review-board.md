# Review board

The review board shows every page on one map, edits a page in place, compares its design variants, and records review changes for a coding agent. It is a development tool. It is not part of the production build.

## Choose how to request a change

- **Review board controls.** Use a T3 browser annotation on the control itself, such as a toolbar button or an inspector field.
- **Variant appearance or behavior.** Select the element inside the preview frame. Edit a value, or write a note. **Changes** has two row types: **Edits** saves value edits without an agent; a note row sends one note to an agent.

## Use the map

1. Start the development server with `npm run dev`. Open the launcher and choose **Review board**. The map shows one frame per app, one row per variant, and one live tile per named preview, in manifest order. A new preview in an app's manifest appears after a reload.
2. Drag or scroll to pan. Pinch, or hold Cmd or Ctrl and scroll, to zoom. Choose an app name to zoom to its frame. Keys: `+`, `-`, `0` (100%), `1` (fit all), and the arrow keys to move between tiles.
3. Choose a tile to open its page in place. A choice of another tile opens that one. The toolbar of the open page has two modes. Cmd+Shift+C or Ctrl+Shift+C changes the mode, also from inside the page.
   - **Select elements** (default): a click selects an element for the inspector. It stays on after a selection.
   - **Play:** use the page. Navigation clears the selection. Escape and the arrow keys belong to the page.
4. Escape clears the selection. With no selection, it closes the page and returns to the earlier view of the map. A page that was used in Play loads again, so that the tile shows its named state.
5. **Compare variants** shows the open page's route, scenario, and selected element in every variant that has the route. **Map** returns.
6. The panel shows the changes of one app and names it. The **App** choice, an app name on the map, and an open page set it.
7. A closed tile shows the drafts that were made on its own route. After **Save**, every tile shows the committed result.
8. A change in **Changes** opens its tile. A change on a page without a tile opens in Compare.

The URL keeps the open page, the width, and the camera. A URL with `variants` opens Compare.

## Use Compare

1. Choose **Compare variants**. The URL keeps the app, variants, width, route, and scenario.
2. Navigate in any preview. Variants with the same route ID follow. A variant on standby receives no navigation, selection, or changes:
   - "has no page for this route": the variant has no route with that ID.
   - "has no record for this page": the variant has the route, but its page shows a not-found state.
3. Choose **Select element** (Cmd+Shift+C on macOS, Ctrl+Shift+C elsewhere; Escape ends it) and click an element. The keys also work while focus is in a preview. In Chrome, the browser can take Cmd+Shift+C for its developer tools; then use the button. The board selects the exact element under the pointer. While **Select element** is on, the page does not react to the pointer, so the inspector shows the element's normal state, not its hover, focus or pressed state. Use the breadcrumb above the inspector to select a parent element.
   - **More variants:** the variant icons sit with the other scope icons. **This variant** keeps the first selected variant. **All variants** selects the matching element in every other focused preview. While an element is selected, the caption of each other preview says "click to select here too"; a click anywhere in that preview adds its matching element, and a second click removes it. The matching element has the same structure and the same text, else it is the one element with the same text (Reading Room shows the Book intro in another structure), else it has the same structure. A preview without a match says "no matching element". **All variants** has two pressed looks. Some variants (a click in one other preview): the normal pressed look, with a light blue icon on hover; a click selects all. All variants: a blue button with a dark gray icon. The inspector shows the values of the first selected element. Each edit, note, text and **Request change** applies to every selected variant, with each variant's own value as "before". A newly selected variant gets the current text draft. **Request change** sends one note per variant. A new selection, a breadcrumb choice, or a route change that a variant does not follow removes the other variants. Escape clears the selection. Text in the **Note** box becomes a note draft when the selection goes away.
4. Set the **Scope** before you edit:
   - **Variant:** the selected variants.
   - **Elements:** inside a repeated element, such as a member card, choose this instance only or the same element in every instance.
   - **Widths:** all widths or one width range.
   - **State:** for an element with its own state styles, choose **Base** or a state. Edits then change only that state's values. A state change appears with the state name in **Changes**.
     - **Hover:** the pointer is over the element.
     - **Focus:** keyboard focus, for an element that can take focus. The selection outline is hidden, so the element's own focus ring shows. The inspector adds a **Focus ring** section.
     - **Pressed:** the pointer presses the element. The element also shows its hover styles.
   - **Component state:** some elements show only in a component state, for example in the **Archive** tab of the live program page. Open the state in the preview with the mouse or keyboard, then select the element. The inspector shows "Shows in Archive tab". When you open the change later, the board opens the tab first. Each state is declared once per route in `src/club-web/state-actions.ts`, with names from the page's own tab definitions, so a renamed tab keeps its state. An element in a state without a declaration shows a warning, because an agent cannot reproduce it.
5. **Text:** an element with exactly one text of its own, such as a heading, a button label, or a tab label, shows a **Text** area. An edit makes one draft per selected variant and shows at once in those previews, at every width. The inspector only edits. The board groups drafts with the same text and new value, asks the queue where the text is, and shows the default handling in one line in the details of the **Edits** row:
   - The text is in each variant's own files: Save edits them.
   - The text is in a shared file (outside every variant directory), and every variant that shows it is selected: Save makes one edit to the shared file.
   - The text is in a shared file, and only some of those variants are selected: Save adds the copy key with the new text to each selected variant's `copy.ts` when the text comes from `src/pages/copy.ts`; otherwise an agent must do it. **Edit the shared file instead** names the other variants that it also changes.
   - The text is not exactly one string literal under `src/` (outside `src/workspace/`): the text gets its own agent row, like a note.
6. Edit values in the inspector. Each edit becomes a draft at once. When a source style changes, for example after Save, the inspector reads the element's values again. It reads two kinds of source value. Number fields show the measured value. For size, margin, and padding, the controls take their state from the CSS value (`computedStyleMap()`), which keeps `auto`, `fit-content`, and percentages. So a source `margin-inline: auto` presses **Center in the parent**. A change records that CSS value as its "before". A draft that equals it is no change, but a fixed width that equals the measured width is a change. A section with a draft has a reset button. The **Space** section edits padding and margin in pairs, or on each side with the icon at the end of the row. A pair with two values shows both, such as `16, 0`. An empty **Maximum width** removes the limit. **In parent** aligns an element in its flex or grid parent; a click on the pressed icon follows the parent again. A choice that cannot move the element, because the parent has no free space, is disabled, and its tooltip says why. In a flex row or column, the parent sets the position along the row or column: the arrow button selects the parent, whose **Layout** section sets it. In a block parent, **Left**, **Center**, and **Right in the parent** set automatic side margins. They also set a content-sized width when the element fills its parent. A block parent has no vertical choices, because automatic vertical margins do not move a block. **Line height** is a factor of the font size, and **Letter spacing** is a percentage of it, so both follow a new font size. With more selected variants, a control shows **Mixed** when their values differ. A color can be a theme color by name: the swatch book icon lists the page's named colors, with the variant's own first. The change records `var(--primary)`, so the color follows the theme, also in dark mode. With more selected variants, the list has only the names that all of them have. After **Save**, the inspector shows the hex value, because several names can have the same color. Use **Note** for a change that the properties cannot express. **Save note** adds the note as a new row and clears the box for the next note. **Request change** saves the note and sends it to the agent at once.
7. **Changes** shows two row types. The arrow at the start of a row shows its details. The drafts survive a reload of the board. Choose a change in the details to open its page and select its element. Clear **Show changes in previews** to compare with the source. The previews show every draft until it is committed, also while an agent works.
8. **Edits** holds every style and text draft of the app. **Save** (disk icon) writes them to source and commits them, without an agent or a model, and without a Compare: you saw each value. A style goes to the variant's `edits.css` (`src/workspace/review/queue/edit-source.ts`) with the class selector that the board recorded when you selected the element; the variant imports `edits.css` after its own stylesheet. While the queue writes and checks the edits, the icon has the yellow *processing* background. The check runs typecheck, the build, and only the unit tests that import a changed file (`vitest related`); it takes a few seconds. When the commit is in `main`, the icon is a green check for two seconds, then the row goes away. The previews take the commit through hot updates, without a reload. If a check fails, the icon has the red *failed* background, the details show the reason, and the drafts stay: Save again. **Discard** (x icon) removes all edit drafts at once, without a warning.
9. A note row has two icons, as the Edits row has. The first icon shows the note's state. **Send** (paper airplane) gives the note to an agent as its own batch. The icon then turns into a spinner: yellow while the batch waits, purple while an agent works. When the agent reports, it becomes **Accept and commit** (disk icon), then a spinner while the queue commits, then a green check. A problem shows a warning icon; its tooltip and the row details give the reason. **Remove** (x icon) removes an unsent note; after Send it becomes **Withdraw**. The agent's work and its questions show in the T3 Code thread "Review queue".
10. An agent changes files only in a worktree that the queue makes for it. It never changes the main checkout and commits nothing. While the agent works, **Watch** in the row's details shows the agent's worktree (pane **current**) next to `main` (pane **previous**): each file it saves shows at once. Both panes also show your open edits, so the only difference is the agent's change. When the agent reports, the queue freezes the worktree as the candidate, and the pane switches to it.
11. When the agent is done, the board opens **Compare** on the result by itself, unless another comparison or a page on the map is open (then choose **Compare** in the row's details), and the info icon becomes **Save**. Save commits the result, with a `Review-Request` line: a spinner while the queue checks it, then a green check for two seconds, then the row goes away. **Withdraw** rejects it. If `main` changed the same files in the meantime, the check sends the note to the agent again.
12. A note that needs a change outside its variant is **blocked**: the info icon becomes a warning, and the details name the shared file. **Request shared change** sends a note with the `shared` scope. After that change is committed, choose **Send again** on the blocked row.
13. Closed work moves to the collapsed **History** section. After a note was withdrawn, **Edit and resubmit** puts it back in **Changes**. The development server sends each queue change to the board, so the status updates without a reload. While a batch waits for an agent or a check, the board also asks the queue every 3 seconds: a preview tab that lost its connection to the development server (for example after a server restart) still updates. Reload such a tab to get code changes again. Run one development server only: the agents call port 5173.

A request holds change records of format version 4, defined in `src/workspace/review/change-set.ts`. The development iframe bridge supplies the Effect UI component name and instance path. The `file` and `line` fields are `null`.

Each change also records `element.state`, the state of the owning component instance when the reviewer selected the element:

- `model` and `props`: the instance's Model and props, encoded with its Schemas.
- `entries`: the instance's message log entries in Wire format. `Story.fromLog(Component, entries, { path })` from `effect/ui/testing` replays them to that state, so an agent can reproduce it in a Story or Scene test.
- `session` and `seq`: the preview frame's DevTools session and its latest log entry at selection. While that session is open, the `@effect/ui-devtools` MCP tool `show_entry` paints the preview as the reviewer saw it. `resume` returns to the live page.

**CSS and runtime** in the inspector shows the log entry number, the Model, and the props of the selected element's instance.

## Known limits

- The map shows named previews only. Use Play or Compare for another route.
- A tile shows one screen of the page. A normal wheel scrolls an open page.
- A page without a variant ID, such as Email, opens for viewing only.
- A touch screen pans with one finger. Use the buttons to zoom.
- In a workspace frame, a page can move the focus only while it has the focus (`src/workspace/bridge.dev.ts`). Otherwise each page that loads takes the keyboard.
- The board works only with development servers on the same origin.
- A change records one variant. An edit with more selected variants records one change per variant. A fix for a shared component needs a note that names the other variants.
- A variant joins the selection only when its preview has an element with the same selector on the same page. An element in a closed component state, such as another tab, is not found: open the state in that preview first, before you select the element.
- Draft changes stay in this browser. Submitted requests stay in the local queue for this checkout.
- An element without a review ID is identified by its child path from the nearest review ID, `main`, or `body`. A structural source change can break that path. The board reports when it cannot find the element of a change.
- The inspector edits a fixed set of longhand CSS properties and an element's own text. Notes cover structure and behavior.
- Save writes the class selector that fits the element on the page where you selected it. The same selector can also match elements on other routes. For one instance of a repeated element, the selector uses its position. Use a note when the edit must follow a different rule.
- An edit in `edits.css` wins over a variant rule of the same specificity, because it loads later. It can lose to a more specific rule.
- Focus compares route IDs. A page must mark a missing record with `data-review-id="not-found"`, or its variant stays in focus and shows its own not-found page.
- Only navigation that follows pointer or keyboard input in a preview leads the other variants. Redirects and navigation that the board sends do not.
- The inspector displays the owning Effect UI instance path, for example `/ClubWeb/DirectoryPage[]/MemberCard[mina-rao]`.
- `show_entry` works only while the review session that recorded a change is open. After a reload, use `Story.fromLog` with the exported entries.
- `element.state` keeps at most 100 log entries of one instance, from a `Mounted` or `Update` entry. Encoded values larger than 16 KB are placeholders, which `Story.fromLog` cannot decode.
- Drafts stored by an earlier board version do not load.

## Agent notification

The development server can start an agent turn when the reviewer sends a note. Put a webhook URL in `webhook-url` in the checkout's queue directory, `~/.local/state/everest/review-queue/<sha256 of the checkout path>/`. Use `https`, or `http` on a loopback address such as the local T3 server. Set the file mode to `600`. The server sends only `{ "event": "review-request", "count" }`, once per Send, with the number of new batches. The agent session reads the queued batches with `npm run review:queue -- list` and starts one worker per batch. The worker claims its batch with `claimBatch` and reports with `reportBatch` or `blockBatch`. Without the file, the server sends nothing.
