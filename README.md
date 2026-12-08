# ShelfVis

A planner for shelving units and front-opening stacking bins. You work on one shelf at a time:

- See the shelf from the front, as large as the window allows. A depth strip above it shows how far back each thing reaches.
- Add bins from the **Add** cards in the left rail: click a size, or drag it onto a shelf.
- Send things to other shelves by dropping them on the room map.
- Label each bin and list what's inside.

The app refuses arrangements that can't exist physically, and tells you why. Examples:

- A stack taller than the shelf's clear height.
- A bin deeper than the shelf.
- Two things overlapping.
- A bin stacked on a different kind of bin, or anything stacked on a custom item.

Everything is saved in the browser's `localStorage`. Each person who opens the app gets their own layouts and their own Custom library. Use **Export → Backup** to move a layout between browsers; the file also carries the Custom library, and importing it adds the saved items that are not there yet.

## Features

- **Bin sizes:** an editable table, pre-filled with XL / L / MW / MT / M / S / XS. Accepts tape-measure fractions such as `14 3/4`.
- **Custom items:** laptops, monitors, bags and so on, with your own dimensions. Nothing stacks on them.
- **Custom library:** items you save appear under **Custom** in the left rail, in every layout. Click one to put another on the shelf in view, or drag it onto a shelf, the room map or holding. Save one from the **New item** dialog ("Save to Custom" is ticked by default) or with **Save to Custom** on a selected item. A saved item is a template: each one you place is its own item with its own ID, so editing or deleting the saved one never changes what is already on your shelves. Deleting one offers Undo.
- **Rack setup:** a new layout starts with one unit (three tiers under an open top). Add any number of units, each with any number of shelves. Only the top shelf of a unit can be an open top, which can go up to the ceiling. The size in the shelf's header opens the settings for that one shelf.
- **Readable labels:** nothing on the shelf is drawn smaller than 10 px. A label that does not fit is cut with an ellipsis (hover for all of it); something too thin to write on, such as a laptop lying flat, is named just above it.
- **Depth strip:** press **Depth** or `V`. It sits above the shelf: one bar per stack or item, with its depth; red if it is deeper than the shelf. Click a bar to select its column, or drop a bin on the strip. It is off until you switch it on.
- **Zoom:** `+`, `−` and `0` (Fit), or the buttons in the shelf's header. Zooming keeps the middle of what you see where it is, or brings the selected bin to the middle. While the shelf is larger than the window, a small overview in the header shows where you are: drag its frame, or click where you want to look. Dragging empty space on the shelf moves it too, and so do the wheel and the trackpad. There are no scrollbars.
- **Line up a shelf:** four buttons in the shelf's header push everything left or right, centre it, or spread it evenly. The order along the shelf stays the same.
- **Problems and counts:** problems are listed under the room map; click one to go to the stack it is about. Each **Add** card shows how many of that size the plan uses, and out of how many you own (`9/6` when you need more).
- **Room map:** click a shelf to open it. Drag a bin onto the map to send it to that shelf, or hover there to open the shelf. Sending something away (by a drop or with "Move to…") keeps you where you are; the message that says where it went has a **Go there** button.
- **Holding area:** the bar along the bottom, for things that are off the shelves while you rearrange.
- **Permanent IDs:** every bin is `B-001`, `B-002`… and every custom item `I-001`… The ID stays with it wherever it moves and is never used again, so it can be written on the bin. It shows next to the location code (`U2-T1-C3-L2`), which says where the thing is now. Setup › Placement rules can hide the IDs.
- **Search:** find any label, contents or ID (`/` or Ctrl/⌘+K).
- **Undo / redo:** up to 150 steps. Deleting says what went, with an **Undo** button. Undoing a change on another shelf takes you to that shelf.
- **Light and dark themes:** follows the system setting, or set one yourself.
- **Exports:**
  - PNG, SVG, or print / PDF (one page per unit plus a summary).
  - Plain text, or CSV for Excel / Sheets.
  - JSON backup and import.

## Screen sizes

The layout is made for a laptop, 1280 to 1440 px wide, and has room to spare on anything larger.

- The panel for the selected bin opens over the right edge of the shelf and closes when nothing is selected. Opening it never changes the size of the drawing: the shelf slides, if it has to, so that what you selected stays in view.
- In a window narrower than 1280 px the left rail (room map, problems, bins to add, saved custom items) folds away behind the button at the left of the top bar, and the shelf takes the full width. There is no phone layout.

## Develop

Requires Node 20.19+.

```bash
npm install
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app with hot reload. |
| `npm run typecheck` | Type-check the app and the tests. |
| `npm run lint` | Lint with Oxlint (React, hooks, TypeScript and import rules, including the ones that need types), then look for unused files, exports and dependencies with knip. |
| `npm test` | Unit tests (Vitest) for the model and the store. |
| `npm run e2e` | Browser tests (Playwright): builds the app, serves it and drives it in Chromium. |
| `npm run build` | Type-check, then build to `dist`. |

### Linting

- Rules are in `.oxlintrc.json`. Each rule that is switched off has its reason next to it.
- The project is on TypeScript 7, which ESLint's TypeScript plugin cannot load, so linting uses Oxlint. Its type-aware rules come from the `oxlint-tsgolint` package.
- To silence one line, say why: `// oxlint-disable-next-line <rule> -- <reason>`. A directive that silences nothing is itself reported.

### Browser tests

One-time setup, to download the Chromium that Playwright drives:

```bash
npx playwright install chromium
```

Then:

```bash
npm run e2e
```

- The specs are in `e2e/`. They cover the everyday paths, the exports, the layout rules (text size, nothing rescaling the drawing), and one test for each bug fixed so far.
- Each run makes its own build in `dist-e2e` and serves it on port 4317, so it does not disturb `npm run dev` or `npm run preview`.
- Run one file or one test with `npm run e2e -- regressions` or `npm run e2e -- -g "two tabs"`.
- To use a Chromium that is already on the machine instead of downloading one, set `PW_CHROMIUM_PATH` to its executable.

## Deploy to Vercel

The app is fully static (no server, no API, no environment variables).

1. Push this repo to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo.
3. Vercel detects **Vite** on its own: build command `npm run build`, output directory `dist`. Leave the defaults and deploy.

The app has no client-side routes, so no `vercel.json` rewrite is needed.

## Caveats

- **The checks are only as good as your measurements.** Use outside dimensions, including rims and lips.
- **Data lives in one browser profile.** Clearing site data deletes it, and so can some browsers' storage eviction (Safari can clear script-written storage for sites you haven't visited in 7 days). Download a backup.
- **Front-row only.** Nothing is planned behind anything else. The depth strip shows the depth each thing uses, but you can't place a second row.
