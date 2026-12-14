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
5. **Compare variants** shows the open page's route, scenario, and selected element in every variant that has the route. **Map** returns. With an element selected, Map opens the selected variant's page, fitted to the view, and selects the element there again; Escape clears the selection, then closes the page.
6. The panel shows the changes of one app and names it. The **App** choice, an app name on the map, and an open page set it.
7. A closed tile shows the drafts that were made on its own route. After **Save**, every tile shows the committed result.
8. A change in **Changes** opens its tile. A change on a page without a tile opens in Compare.
9. **Note pins.** Each open agent row (a note, a proposal, or a sent batch) shows as a numbered pin on the closed tile of its exact page, at the top right corner of its element. The number is the row's number in **Changes**. Shape and mark show the state: a ring when not sent, `…` while it waits or the agent works, `✓` when ready to accept, `!` for a problem. A pin opens its page, selects its element, and marks its row in **Changes** until the page closes. The pins of a tile are Tab stops while that tile is the current one. The tile's frame reports where each element is (`PinsPlaced`, with the frame's key, so a report from another width or load does not count). A frame without pins measures nothing. An element above or below the visible part of the page gets its pin at the tile's edge, with an arrow. A pin whose element does not show sits in a stack at the tile's top right corner, with a dashed edge, and its name says why: in a component state (the closed page never opens a state; the pin opens it), not on the page, or made at another width (the pin opens the page at that width). An unsent text that needs an agent has no pin, and the open page has none (private plans: `product/note-pins.md`).

The URL keeps the open page, the width, and the camera. A URL with `variants` opens Compare.

## Use Compare

1. Choose **Compare variants**. The URL keeps the app, variants, width, route, and scenario.
2. Navigate in any preview. Variants with the same route ID follow. A variant on standby receives no navigation, selection, or changes:
   - "has no page for this route": the variant has no route with that ID.
   - "has no record for this page": the variant has the route, but its page shows a not-found state.
3. Choose **Select element** (Cmd+Shift+C on macOS, Ctrl+Shift+C elsewhere; Escape ends it) and click an element. The keys also work while focus is in a preview. In Chrome, the browser can take Cmd+Shift+C for its developer tools; then use the button. The board selects the exact element under the pointer. While **Select element** is on, the page does not react to the pointer, so the inspector shows the element's normal state, not its hover, focus or pressed state. Use the breadcrumb above the inspector to select a parent element.
   - **More variants:** the variant icons sit with the other scope icons. **This variant** keeps the first selected variant. **All variants** selects the matching element in every other focused preview. While an element is selected, the caption of each other preview says "click to select here too"; a click anywhere in that preview adds its matching element, and a second click removes it. The matching element has the same structure and the same text, else it is the one element with the same text (Reading Room shows the Book intro in another structure), else it has the same structure. A preview without a match says "no matching element". **All variants** has two pressed looks. Some variants (a click in one other preview): the normal pressed look, with a light blue icon on hover; a click selects all. All variants: a blue button with a dark gray icon. The inspector shows the values of the first selected element. Each edit, note, text and **Request change** applies to every selected variant, with each variant's own value as "before". A newly selected variant gets the current text draft. **Request change** sends one note per variant. A new selection, a breadcrumb choice, or a route change that a variant does not follow removes the other variants. Escape clears the selection. Text in the **Note** box becomes a note draft when the selection goes away.
   - **More elements:** Shift-click another element in the same preview to add it to the selection. Shift-click a selected element to remove it. This also works in Compare after a selection, when Select element is off. A click inside an icon selects the whole icon. With more than one element, the inspector shows the number of elements, a chip for each element in its parent, the **Elements** and **Widths** scope, the property sections that apply to every element, and the note. For example, the **Text** section shows only when every element has text, and **Layout** only when every element is a container. A value that differs between the elements shows as Mixed. A new value goes to each element, as one style change for each. The inspector does not show the element path, the Text field, the states, **Size**, or **In parent**, because they are for one element. The selection stays in one variant: **All variants** and a click in another preview are off. A width change on the Map and the change from the Map to Compare keep all the elements. **Save note** and **Request change** write one note for all the elements, with one group ID. The Changes section shows the group as one row, and the agent applies the note once, to all the elements together. **Request change** sends only the note that it writes; an older note on the same element stays a draft. With **Every similar element**, each element matches its similar elements. The count then includes them, and a chip shows how many elements it covers, for example `× 3`.
4. Set the **Scope** before you edit:
   - **Variant:** the selected variants.
   - **Elements:** inside a repeated element, such as a member card, choose this instance only or the same element in every instance. An element without a review key offers **Every similar element** when its parent, or an ancestor's parent, repeats it: for example the H2 of each section of the Mission page. It selects the element at the same place in each repeated sibling. An element with a class also offers **Every p.intro on this page** (its tag and classes) when the class reaches more elements, for example the intro under the Mission title and the intro of each section. This scope crosses repeated parts and components. Save writes one rule that matches exactly those elements on the page. Risk: the rule can also match similar elements on other routes.
   - **Widths:** all widths or one width range.
   - **State:** for an element with its own state styles, choose **Base** or a state. Edits then change only that state's values. A state change appears with the state name in **Changes**.
     - **Hover:** the pointer is over the element.
     - **Focus:** keyboard focus, for an element that can take focus. The selection outline is hidden, so the element's own focus ring shows. The inspector adds a **Focus ring** section.
     - **Pressed:** the pointer presses the element. The element also shows its hover styles.
   - **Component state:** some elements show only in a component state, for example in the **Archive** tab of the live program page, in the player of an archive recording (the Archive tab, then **Play recording**), in the Pocket Atlas navigation menu (a dialog at phone width), or in the open list of a directory filter or of the Contribute format field. Open the state in the preview with the mouse or keyboard, then select the element. The inspector shows, for example, "Shows in Archive tab", "Shows in Navigation menu", or "Shows in Location or region list". When you open the change later, the board opens the state first, one step at a time. The states are declared in `src/club-web/state-actions.ts`: tabs, lists, and recordings once per route, with names from the page's copy, so a renamed tab or field keeps its state; the site menu per variant, because each variant draws its own chrome. A state is a list of steps with accessible names, outermost first (`steps`, `StateStep` in `src/workspace/manifest.ts`): `SelectTab { list, tab }`, `OpenDialog { trigger, dialog }`, `OpenSelect { select }`, or `Expand { button }` (a disclosure button with `aria-expanded` that shows the content its `aria-controls` names). A control that is itself in a state adds that state's steps first, so a recording is `SelectTab`, then `Expand`. Each play button has the recording's title in its name, so the buttons have different names. A draft or request from before 2026-12-14 has one `step`; loading gives its `steps`. While you select an element, the preview gets no press, so an open dialog or list stays open. An element in a state without a declaration shows a warning, because an agent cannot reproduce it.
5. **Text:** an element with exactly one text of its own, such as a heading, a button label, or a tab label, shows a **Text** area. An edit makes one draft per selected variant and shows at once in those previews, at every width. The inspector only edits. The board groups drafts with the same text and new value, asks the queue where the text is, and shows the default handling in one line in the details of the **Edits** row:
   - The text is in each variant's own files: Save edits them.
   - The text is in a shared file (outside every variant directory), and every variant that shows it is selected: Save makes one edit to the shared file.
   - The text is in a shared file, and only some of those variants are selected: Save adds the copy key with the new text to each selected variant's `copy.ts` when the text comes from `src/pages/copy.ts`; otherwise an agent must do it. **Edit the shared file instead** names the other variants that it also changes.
   - The text is shared data: it is only in one file under `src/data/`, for example a session title in `src/data/fixtures/program.json`. Data is content, the same in every variant, so there is no variant choice: Save replaces each exact occurrence in that file, and the line says that every variant changes.
   - The text is not exactly one string literal under `src/` (outside `src/workspace/`): the text gets its own agent row, like a note.
6. Edit values in the inspector. Each edit becomes a draft at once. A new value replaces the draft of the same element selector, variant, width range, state, and property. A style draft is one rule for the variant: it shows on every page where its selector matches, and the same selector on another page edits the same draft. A text draft belongs to its page. When a source style changes, for example after Save, the inspector reads the element's values again. It reads two kinds of source value. Number fields show the measured value. For size, margin, padding, line height, and letter spacing, the controls take their state from the CSS value (`computedStyleMap()`), which keeps `auto`, `fit-content`, percentages, and a line height factor. So a source `margin-inline: auto` presses **Center in the parent**, and the margin field shows **Auto**. An automatic width or height takes its size mode from the layout: in a block parent, the width fills and the height hugs; along a flex row or column, it hugs unless `flex-grow` makes it fill; across the row or column, and in a grid cell, it fills when the element stretches, and hugs otherwise. A change records that CSS value as its "before". A draft that equals it is no change, but a fixed width that equals the measured width is a change. When a draft changes, the board measures the element again: its size, and the free space in its parent. So a Hug or Fill draft's number field shows the size in the preview, and **Fixed** records that size. A section with a draft has a reset button. The **Space** section edits padding and margin in pairs, or on each side with the icon at the end of the row. A pair with two values shows both, such as `16, 0`. So do a gap, a corner radius, and a border width with more than one part; a new number sets every part. An empty **Maximum width** removes the limit. **In parent** aligns an element in its flex or grid parent; a click on the pressed icon follows the parent again. A choice that cannot move the element, because the parent has no free space, is disabled, and its tooltip says why. In a flex row or column, the parent sets the position along the row or column: the arrow button selects the parent, whose **Layout** section sets it. In a block parent, **Left**, **Center**, and **Right in the parent** set automatic side margins. They also set a content-sized width when the element fills its parent, for each selected variant that needs it. Their reset removes the margins, and the display and width only when these choices wrote them: a width from **Size** stays. A block parent has no vertical choices, because automatic vertical margins do not move a block. **Line height** is a factor of the font size, and **Letter spacing** is a percentage of it, so both follow a new font size. With more selected variants, a control shows **Mixed** when their values differ. A color can be a theme color by name: the swatch book icon lists the page's named colors, with the variant's own first. The change records `var(--primary)`, so the color follows the theme, also in dark mode. With more selected variants, the list has only the names that all of them have. After **Save**, the inspector shows the hex value, because several names can have the same color. Use **Note** for a change that the properties cannot express. **Save note** adds the note as a new row and clears the box for the next note. **Request change** saves the note and sends it to the agent at once.
7. **Changes** shows two row types. The arrow at the start of a row shows its details. Each agent row has a number, 1, 2, … per app (the Map will show it as a pin; private plans: `product/note-pins.md`). The number can change after Send. The rows, their numbers, and their states come from `agent-rows.ts`. The drafts survive a reload of the board. Choose a change in the details to open its page and select its element. A change for every instance opens with the instance that was selected, and a change of the other app switches the app. Clear **Show changes in previews** to compare with the source. The previews show every draft until it is committed, also while an agent works.
8. **Edits** holds every style and text draft of the app. **Save** (disk icon) writes them to source and commits them, without an agent or a model, and without a Compare: you saw each value. A style goes to the variant's `edits.css` (`src/workspace/review/queue/edit-source.ts`) with the class selector that the board recorded when you selected the element; the variant imports `edits.css` after its own stylesheet. While the queue writes and checks the edits, the icon has the yellow *processing* background. The check runs typecheck, the build, and only the unit tests that import a changed file (`vitest related`); it takes a few seconds. When the commit is in `main`, the icon is a green check for two seconds, then the row goes away. The previews take the commit through hot updates, without a reload. If a check fails, the icon has the red *failed* background, the details show the reason, and the drafts stay: Save again. Before Save, each preview checks its style drafts in the form that Save writes: the recorded rule after the variant's prefix, without `!important`, where `edits.css` loads. A draft shows in the preview even where a stronger source rule wins, because it has `!important`. When the saved rule would lose, the edit says "Does not show after Save", and Save names it and writes nothing: remove it, or describe the change in a note. The check covers the base state on each preview's current page; drafts in another state or on another page are not checked. Save, Save text, and a request use one set of checks before the queue makes a worktree (`validateEdits`, `validateTextEdit`, `validateSubmission` in `queue/protocol.ts`): a property that the inspector edits, one plain value (no `;`, braces, comments, or `!important`), a width range of the board, valid variant IDs, and every style and text inside the variants of the Save. The reason names the element. **Discard** (x icon) removes all edit drafts at once, without a warning.
9. A note row has two icons, as the Edits row has. The first icon shows the note's state. **Send** (paper airplane) gives the note to an agent as its own batch. The icon then turns into a spinner: yellow while the batch waits, purple while an agent works. When the agent reports, it becomes **Accept and commit** (disk icon), then a spinner while the queue commits, then a green check. A problem shows a warning icon; its tooltip and the row details give the reason. **Remove** (x icon) removes an unsent note; after Send it becomes **Withdraw**. The agent's work and its questions show in the T3 Code thread "Review queue".
10. An agent changes files only in a worktree that the queue makes for it. It never changes the main checkout and commits nothing. While the agent works, **Watch** in the row's details shows the agent's worktree (pane **current**) next to `main` (pane **previous**): each file it saves shows at once. Both panes also show your open edits, so the only difference is the agent's change. When the agent reports, the queue freezes the worktree as the candidate, and the pane switches to it.
11. When the agent is done, the board opens **Compare** on the result by itself, unless another comparison or a page on the map is open (then choose **Compare** in the row's details), and the info icon becomes **Save**. Save commits the result, with a `Review-Request` line: a spinner while the queue checks it, then a green check for two seconds, then the row goes away. **Withdraw** rejects it. If `main` changed the same files in the meantime, the check sends the note to the agent again.
12. A note that needs a change outside its variant is **blocked**: the info icon becomes a warning, and the details name the shared file. **Request shared change** sends a note with the `shared` scope. After that change is committed, choose **Send again** on the blocked row.
13. Closed work moves to the collapsed **History** section. After a note was withdrawn, **Edit and resubmit** puts it back in **Changes**. The development server sends each queue change to the board, so the status updates without a reload. While a batch waits for an agent or a check, the board also asks the queue every 3 seconds: a preview tab that lost its connection to the development server (for example after a server restart) still updates. Reload such a tab to get code changes again. Run one development server only: the agents call port 5173.

A request holds change records of format version 4. The board keeps each change as a `LocalDraft` (`src/workspace/review/change-set.ts`); a request holds its submitted copy, a `SubmittedChange` (`src/workspace/review/queue/protocol.ts`). The development iframe bridge supplies the Effect UI component name and instance path. The `file` and `line` fields are `null`.

Each change also records `element.state`, the state of the owning component instance when the reviewer selected the element. A submitted change carries it within a budget, because the queue takes at most 256 KB per operation: the changes of one request share 128 KB of state records, at most 32 KB each (`snapshot` in `queue/board-command.ts`). A record that is too large goes without its `entries` (`entries: null`), and a record that is still too large goes as `null`. The record is evidence: the agent reproduces the state from the route, the scenario, and the declared component state (`action.steps`), and can check the Model and props, or replay the entries in a test. The record has:

- `model` and `props`: the instance's Model and props, encoded with its Schemas.
- `entries`: the instance's message log entries in Wire format, or `null` when they did not fit the budget. `Story.fromLog(Component, entries, { path })` from `effect/ui/testing` replays them to that state, so an agent can reproduce it in a Story or Scene test.
- `session` and `seq`: the preview frame's DevTools session and its latest log entry at selection. While that session is open, the `@effect/ui-devtools` MCP tool `show_entry` paints the preview as the reviewer saw it. `resume` returns to the live page.

**CSS and runtime** in the inspector shows the log entry number, the Model, and the props of the selected element's instance.

## Inspector controls

What each inspector section and control does, made from `src/workspace/review/controls/catalog.ts`. After a change to the catalog, run `npm run review:contract -- --guide` to write these tables again; a unit test fails while they differ. Agents read the same catalog with `npm run review:contract -- --json` (`controls`).

<!-- controls:start -->
| Section | Shows | For a group | Properties |
|---|---|---|---|
| Target | Always. A group shows the element count, a chip for each element, Elements, and Widths. | yes | — |
| Layout | For an element with child elements, or with a flex or grid layout. A group: when every element has child elements. | yes | `display`, `flex-direction`, `flex-wrap`, `align-items`, `justify-content`, `justify-items`, `gap` |
| In parent | For one element in a flex or grid parent, or a block in a block parent. Not for a group. | no | `align-self`, `justify-self` |
| Size | For one element. Not for a group. | no | `width`, `max-width`, `height`, `flex-grow` |
| Space | Always. | yes | `padding-top`, `padding-right`, `padding-bottom`, `padding-left`, `margin-top`, `margin-right`, `margin-bottom`, `margin-left` |
| Appearance | Always. | yes | `opacity`, `border-radius` |
| Fill | Always. Without a fill, only its Add button shows. | yes | `background-color` |
| Border | Always. Without a border, only its Add button shows. | yes | `border-style`, `border-width`, `border-color` |
| Text | For an element with its own text. A group: when every element has its own text. | yes | `font-size`, `font-weight`, `font-style`, `text-decoration-line`, `line-height`, `letter-spacing`, `color`, `text-align` |
| Focus ring | In the Focus state only. Without a ring, only its Add button shows. | yes | `outline-style`, `outline-width`, `outline-color`, `outline-offset` |
| Note | Always. | yes | — |

| Section | Control | Kind | Writes | Values |
|---|---|---|---|---|
| Target | Variants | scope | — | This variant, or All variants: the matching element in each focused variant |
| Target | Elements | scope | — | This element only; Every (component) or Every similar element; Every (tag.class) on this page |
| Target | Widths | scope | — | every width, or one media range: phone, tablet, desktop |
| Target | State | scope | — | Base, Hover, Focus, Pressed: the states that source rules style on the element |
| Target | Text | text | — | the element's own text; a text draft, saved to source or sent to an agent |
| Layout | Flow | choice | `display`, `flex-direction` | No layout (block), Vertical (flex column), Horizontal (flex row), Grid |
| Layout | Wrap | toggle | `flex-wrap` | wrap or nowrap; for a flex row or column |
| Layout | Alignment | matrix | `align-items`, `justify-content`, `justify-items` | start, center, or end on each axis |
| Layout | Gap | number | `gap` | px, 0 or more |
| Layout | Space between | toggle | `justify-content` | space-between, or start; for a flex row or column |
| In parent | Horizontal position | choice | `align-self`, `justify-self` | Left, Center, or Right in the parent; a second click follows the parent |
| In parent | Vertical position | choice | `align-self`, `justify-self` | Top, Middle, or Bottom of the parent; a second click follows the parent |
| In parent | Horizontal position | choice | `margin-left`, `margin-right`, `display`, `width` | Left, Center, or Right in a block parent: automatic side margins, with a block display and a content width when needed |
| In parent | Select the parent | action | — | selects the flex parent, whose Layout sets the position along its row or column |
| Size | Width | number | `width`, `flex-grow` | px; only in the Fixed mode |
| Size | Width mode | choice | `width`, `flex-grow` | Fixed (px), Hug contents (fit-content), Fill container (flex-grow 1, or stretch) |
| Size | Maximum width | number | `max-width` | px; empty for none |
| Size | Height | number | `height`, `flex-grow` | px; only in the Fixed mode |
| Size | Height mode | choice | `height`, `flex-grow` | Fixed (px), Hug contents (fit-content), Fill container (flex-grow 1, or stretch) |
| Space | Vertical padding | number | `padding-top`, `padding-bottom` | px for the top and the bottom, 0 or more |
| Space | Horizontal padding | number | `padding-left`, `padding-right` | px for the left and the right, 0 or more |
| Space | Padding top | number | `padding-top` | px for one side; shows after Each side |
| Space | Padding bottom | number | `padding-bottom` | px for one side; shows after Each side |
| Space | Padding left | number | `padding-left` | px for one side; shows after Each side |
| Space | Padding right | number | `padding-right` | px for one side; shows after Each side |
| Space | Each side of the padding | toggle | — | shows one field for each side, or one for each pair |
| Space | Vertical margin | number | `margin-top`, `margin-bottom` | px for the top and the bottom |
| Space | Horizontal margin | number | `margin-left`, `margin-right` | px for the left and the right |
| Space | Margin top | number | `margin-top` | px for one side; shows after Each side |
| Space | Margin bottom | number | `margin-bottom` | px for one side; shows after Each side |
| Space | Margin left | number | `margin-left` | px for one side; shows after Each side |
| Space | Margin right | number | `margin-right` | px for one side; shows after Each side |
| Space | Each side of the margin | toggle | — | shows one field for each side, or one for each pair |
| Appearance | Opacity | number | `opacity` | 0 to 100 % |
| Appearance | Corner radius | number | `border-radius` | px, 0 or more |
| Fill | Add fill | action | `background-color` | #ffffff |
| Fill | Remove fill | action | `background-color` | transparent |
| Fill | Fill color | color | `background-color` | a hex color, or a theme color by name (var(--name)) |
| Border | Add border | action | `border-style`, `border-width` | solid, 1px |
| Border | Remove border | action | `border-style` | none |
| Border | Border color | color | `border-color` | a hex color, or a theme color by name (var(--name)) |
| Border | Border width | number | `border-width` | px, 0 or more |
| Text | Font size | number | `font-size` | px, 1 or more |
| Text | Font weight | number | `font-weight` | 100 to 900, in steps of 100 |
| Text | Line height | number | `line-height` | a factor of the font size; empty for normal |
| Text | Letter spacing | number | `letter-spacing` | % of the font size, written in em |
| Text | Bold | toggle | `font-weight` | bold on (700, or the source weight when it is bold) or off (400) |
| Text | Italic | toggle | `font-style` | italic or normal |
| Text | Underline | toggle | `text-decoration-line` | adds or removes underline |
| Text | Strikethrough | toggle | `text-decoration-line` | adds or removes line-through |
| Text | Text color | color | `color` | a hex color, or a theme color by name (var(--name)) |
| Text | Text alignment | choice | `text-align` | start, center, end, justify |
| Focus ring | Add focus ring | action | `outline-style`, `outline-width` | solid, 2px |
| Focus ring | Remove focus ring | action | `outline-style` | none |
| Focus ring | Focus ring color | color | `outline-color` | a hex color, or a theme color by name (var(--name)) |
| Focus ring | Focus ring width | number | `outline-width` | px |
| Focus ring | Focus ring offset | number | `outline-offset` | px |
| Note | Note | text | — | a change that the controls cannot express, for an agent |
| Note | Save note | action | — | adds the note as a draft row |
| Note | Request change | action | — | saves the note and sends it to an agent |
<!-- controls:end -->

## Add an app or a variant to the board

The board, Save, and agents read one contract. `npm run review:contract` prints what each app and variant supports (view, inspect, save, agent scope) and checks the declarations against the files. `-- --json` prints the same catalog for agents; `-- --schema` prints its JSON Schema. Run it after each step below. It exits with an error when a declaration would make a board operation fail.

1. Register the app in `src/workspace/apps.ts`: a stable ID, the name, the page path (for example `/club-web/`), the source folder, and `support`. `view` shows previews only. `review` lets the board inspect, edit, save, and send notes. The development server adds the source commit to the page of each `review` app, which the queue needs for each request. Changes, queue records, and the board URL (`?app=`) store the ID as `app` (`AppRef`); the name is only for people. A record or a board URL from before 2026-12-13 has the name: reading it gives the ID, and the stored record stays as it is. `AppRef` decodes to the branded type `AppId`, so the compiler tells an app ID from an app name: code that has a name must decode it, and a value that is neither a name nor an ID does not decode. Do not rename an ID: drafts and queue records refer to it.
2. Write the app's manifest (`src/<app>/manifest.dev.ts`) with the record's `id`, `name`, and `href`, and add it to `src/workspace/experiences.dev.ts`. For a `review` app, give each variant group an `id` and an `entry`, a `routeAt` that maps a path to the variant's route ID, the `actions` that open component states (`StateAction`), and `source`: the variant's own folder, `<app source>/variants/<variant ID>` (`variantFolder`). Leave `source` out when the variant's design is in shared files, such as the default Twitter profile: Save then cannot write its styles, and its notes need the shared scope.
3. In the variant folder, a module imports the variant's own stylesheet (`import './<name>.css';`). Save adds `import './edits.css';` after it, so a saved edit wins over a variant rule of the same specificity.
4. In the pages, mark the main element with `data-route-id`, reviewable components with `data-review-id`, and repeated instances with `data-review-key` (a stable data key). Mark a page for a missing record with `data-review-id="not-found"`.
5. Add named previews to the manifest links, and journey tests under `tests/previews/`.

## Find where a style is set (agents)

The inspector shows values, not the rules that set them. Agents find the rule with `npm run review:source`. It opens the variant page without the board, so without drafts, and asks Chrome (DevTools Protocol) which declaration gives the element its value. It prints JSON: the declaration as written (`clamp()`, `var()`), its file and line, the declarations that it overrides with their specificity and `@layer` or `@media`, and where each theme variable that it reads is set. It also records the commit, viewport, theme, and state. With `--change`, it first opens the change's component state (`action.steps`, for example the Archive tab and then a recording) with accessible roles, as an agent's test does, and reports it as `componentState`. A state that the page does not have stops the run with its name.

```sh
npm run review:source -- --change change.json --property color      # a change record or a submission from the queue
npm run review:source -- --variant pocket-atlas --path /live --selector '.tabs-list' --property margin-left --state hover
```

A shorthand or a logical property counts for its longhands: `margin-left` finds `margin-inline: auto`. `"kind": "inherited"` names the ancestor; `"kind": "none"` means the initial value. `"kind": "unknown"` (several `!important` declarations across layers) and `"line": null` (for example a rule that Tailwind adds to `main.css`) mean that the tool is not certain. Use it on demand: a request whose source is not clear, a Save that a stronger rule blocks, a result that does not match the preview. Its result does not change a batch's write scope.

## Known limits

- The map shows named previews only. Use Play or Compare for another route.
- A tile shows one screen of the page. A normal wheel scrolls an open page.
- A page without a variant ID, such as Email, opens for viewing only.
- A touch screen pans with one finger. Use the buttons to zoom.
- In a workspace frame, a page can move the focus only while it has the focus (`src/workspace/bridge.dev.ts`). Otherwise each page that loads takes the keyboard.
- The board works only with development servers on the same origin.
- A change records one variant. An edit with more selected variants records one change per variant. A fix for a shared component needs a note that names the other variants.
- A variant joins the selection only when its preview has a matching element on the same page: the same structure, or else the one element with the same text (see **More variants**). An element in a closed component state, such as another tab, is not found: open the state in that preview first, before you select the element.
- Draft changes stay in this browser. Submitted requests stay in the local queue for this checkout.
- An element without a review ID is identified by its child path from the nearest review ID, `main`, or `body`. A structural source change can break that path. The board reports when it cannot find the element of a change.
- The inspector edits a fixed set of longhand CSS properties and an element's own text. Notes cover structure and behavior.
- Save writes the class selector that fits the element on the page where you selected it. The same selector can also match elements on other routes. For one instance of a repeated element, the selector uses its position. Use a note when the edit must follow a different rule.
- An edit in `edits.css` wins over a variant rule of the same specificity, because it loads later. It can lose to a more specific rule; the save check finds that case for the drafts on the open pages.
- Focus compares route IDs. A page must mark a missing record with `data-review-id="not-found"`, or its variant stays in focus and shows its own not-found page.
- Only navigation that follows pointer or keyboard input in a preview leads the other variants. Redirects and navigation that the board sends do not.
- The inspector displays the owning Effect UI instance path, for example `/ClubWeb/DirectoryPage[]/MemberCard[mina-rao]`.
- `show_entry` works only while the review session that recorded a change is open. After a reload, use `Story.fromLog` with the exported entries.
- `element.state` keeps at most 100 log entries of one instance, from a `Mounted` or `Update` entry. Encoded values larger than 16 KB are placeholders, which `Story.fromLog` cannot decode.
- Drafts stored by an earlier board version do not load.

## Agent notification

The development server can start an agent turn when the reviewer sends a note. Put a webhook URL in `webhook-url` in the checkout's queue directory, `~/.local/state/everest/review-queue/<sha256 of the checkout path>/`. Use `https`, or `http` on a loopback address such as the local T3 server. Set the file mode to `600`. The server sends only `{ "event": "review-request", "count" }`, once per Send, with the number of new batches. The agent session reads the queued batches with `npm run review:queue -- list` and starts one worker per batch. The worker claims its batch with `claimBatch` and reports with `reportBatch` or `blockBatch`. Every caller uses one client (`queue/client.ts`): it decodes each answer with the operation's schema (`OperationResult` in `queue/protocol.ts`) and gives the queue's own message when the queue refuses. The board's queue Commands (`queue/board-command.ts`) get it as the `ReviewQueue` service, so a test can give them a fake queue: `tests/unit/queue-commands.test.ts` runs each Command over `fakeQueue` (`tests/support/fake-queue.ts`) and checks the operations it sends and the message it gives the board. The board component (`ReviewBoard` in `board.ts`) has no side effect when a module imports it; `entry.ts` mounts it. `tests/unit/review-board.story.test.ts` drives its queue flow in a Story: Send, refusals, Compare, and Verify, with each Command settled by hand. The queue also decodes each stored row with these schemas before it answers (`queue/store.ts`). A row that is not valid stops the answer with status 500, and the message names the row. Without the file, the server sends nothing. To show on each agent row which agent will do the request (for example `Agent: claude-opus-5-5 · effort high · full procedure`), link `agents.json` into the same directory: `ln -s <plans>/roles/variant-change-implementer/agents.json agents.json`. The server reads it on each queue read, so an edit shows without a restart. Without it, the rows show no agent line. The preview tests use `tests/support/agents.json` (`EVEREST_REVIEW_AGENTS`).
