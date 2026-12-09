import { expect, test as base, type Download, type Locator, type Page } from '@playwright/test';
import { adoptTypes, emptyBins, type BinRegistry, type MyBin } from '../src/model/bins';
import { defaultLayout } from '../src/model/defaults';
import { migrate } from '../src/model/migrate';
import type { Layout } from '../src/model/types';
import demoLayout from './fixtures/demo.shelfvis.json' with { type: 'json' };
import { binsOf, isBin } from '../src/model/rules';

/** Keys the app keeps in localStorage. */
export const STORE_KEY = 'shelfvis.v1';
export const LIBRARY_KEY = 'shelfvis.custom.v1';
/** The bin registry: Custom bins, how many of each size are owned, colours chosen for built-in sizes. One for every layout. */
export const BINS_KEY = 'shelfvis.bins.v1';
/** Where you were and what is switched on, including which groups ADD shows. */
export const VIEW_KEY = 'shelfvis.view';
/** What the app remembers about backups: when the last full one was, whether anything changed since, and a snooze. */
export const BACKUP_KEY = 'shelfvis.backup';

const DAY = 24 * 60 * 60 * 1000;
/** What BACKUP_KEY holds for someone whose last full backup was `days` ago. */
export const backedUp = (days: number, changes = false) => ({ lastBackupAt: new Date(Date.now() - days * DAY).toISOString(), changes, snoozedUntil: null });

const { binTypes: demoTypes, ...demoRoom } = demoLayout;
/**
 * The demo room as the fixture file has it, without its bin sizes: a layout of version 3, from
 * before each bin carried its own size. Storage that holds it is brought up to date when the app opens.
 */
export const DEMO_V3 = demoRoom as unknown as Layout;
/**
 * The demo room: 4 units × 4 shelves, bins and items on Unit 1 and Unit 2 › T3, one stack in holding.
 * Its bins are built-in ReadySpace sizes. This is the layout as the app keeps it today: the fixture
 * brought up to date, without bin sizes.
 */
export const DEMO = migrate(structuredClone(demoRoom)) as unknown as Layout;
/** What the demo room's file says about bins, as the registry holds it: 6 XL and 20 S are owned, no sizes of one's own. */
export const DEMO_BINS: BinRegistry = adoptTypes(emptyBins(), demoTypes).registry;
/** The demo room as a layout file: an exported layout carries the sizes it uses. */
export const DEMO_FILE = JSON.stringify(demoLayout);

/** A bin size of one's own, as Custom bins hold it: a grey tote, 15 × 21.25 × 12.5. */
export const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 15, d: 21.25, h: 12.5, overlap: 0, color: '#475569' };
/** The demo room's registry with that tote among Custom bins. */
export const DEMO_BINS_TOTE: BinRegistry = { ...DEMO_BINS, mine: [TOTE] };

/** Position of a shelf on the room map (units left → right, shelves top → bottom). */
export const SHELF = {
  U1_TOP: 0, U1_T3: 1, U1_T2: 2, U1_T1: 3,
  U2_TOP: 4, U2_T3: 5, U2_T2: 6, U2_T1: 7,
  U3_T2: 10,
  U4_T3: 13, U4_T2: 14, U4_T1: 15,
} as const;

/**
 * Every test fails if the page logs an error or throws, whatever else it asserts.
 */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on('weberror', (e) => errors.push(`uncaught: ${e.error().message}`));
      context.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`);
      });
      await use(errors);
      expect(errors, 'the page logged errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** The first-run setup page (also what "Run setup again" opens). */
export const setup = (page: Page): Locator => page.locator('.setup');

/** Open the app as a brand-new visitor: nothing is saved, so the setup is showing instead of the app. */
export async function openFresh(page: Page) {
  await page.goto('/');
  await expect(setup(page)).toBeVisible();
  await expect(page.locator('.app')).toHaveCount(0);
}

/**
 * Open the app as someone who has been here before: storage holds this layout (the demo room
 * unless given) and nothing else. Their last full backup was today, so the backup reminder
 * stays out of the way unless `backup` says otherwise. `bins` is the registry they have: the
 * demo room's own (6 XL and 20 S owned) for the demo room or a copy of it, an empty one otherwise.
 */
export async function openWith(page: Page, layout: Layout = DEMO, backup: object | null = backedUp(0), bins: BinRegistry = layout.id === DEMO.id ? DEMO_BINS : emptyBins()) {
  await page.goto('/');
  await page.evaluate(
    ([storeKey, backupKey, binsKey, l, b, r]) => {
      localStorage.clear();
      localStorage.setItem(storeKey, JSON.stringify({ activeId: l.id, layouts: [l] }));
      localStorage.setItem(binsKey, JSON.stringify(r));
      if (b) localStorage.setItem(backupKey, JSON.stringify(b));
    },
    [STORE_KEY, BACKUP_KEY, BINS_KEY, layout, backup, bins] as const,
  );
  await page.reload();
  await expect(page.locator('.layout-switch-name')).toHaveText(layout.name);
}

/**
 * Open the app with an empty room: one unit of 70 × 22 (three 17" tiers under an open top),
 * nothing placed, no bin sizes of one's own. It is what someone has who went through the setup
 * with those answers; the setup itself is not shown.
 */
export async function openEmpty(page: Page) {
  await openWith(page, defaultLayout());
  await expect(page.locator('.app')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export const expectShelf = (page: Page, unit: string, code: string) =>
  expect(async () => {
    await expect(page.locator('.crumb-unit')).toHaveText(unit);
    await expect(page.locator('.crumb-shelf .code-badge')).toHaveText(code);
  }).toPass();

export async function gotoShelf(page: Page, index: number) {
  const target = page.locator('[data-mini-shelf]').nth(index);
  await target.click();
  await expect(target).toHaveAttribute('aria-current', 'true');
}

export const stageBins = (page: Page): Locator => page.locator('.stage-host [data-bin-id]');
/** Front-view columns (stacks and items), in document order. */
export const stageColumns = (page: Page): Locator => page.locator('.stage-host svg > g[data-col-id]');
/** The card for a bin size under ADD in the left rail. */
export const addCard = (page: Page, code: string): Locator => page.getByRole('button', { name: new RegExp(`^Add ${code} bin`) });
export const toasts = (page: Page): Locator => page.locator('.toast');
/** The text of each message on screen, without its button. */
export const toastText = (page: Page): Locator => page.locator('.toast-msg');
/** The button on a message, e.g. "Undo" or "Go there". */
export const toastButton = (page: Page, name: string): Locator => toasts(page).getByRole('button', { name });
/** The Undo and Redo buttons in the top bar. */
export const topBar = (page: Page): Locator => page.locator('.topbar');
/** The drawer for the selected bin, stack or item. Hidden while nothing is selected. */
export const inspector = (page: Page): Locator => page.locator('.inspector-pane');
/** The strip above the front view that shows how deep each thing reaches. */
export const depthStrip = (page: Page): Locator => page.locator('.stage-host [data-depth-strip]');
export const depthToggle = (page: Page): Locator => page.getByRole('button', { name: 'Plan', exact: true });
export const shelfSettings = (page: Page): Locator => page.getByRole('dialog', { name: 'Shelf settings' });
export async function openShelfSettings(page: Page) {
  await page.getByRole('button', { name: /^Shelf settings/ }).click();
  await expect(shelfSettings(page)).toBeVisible();
}
export const dialogs = (page: Page): Locator => page.getByRole('dialog');

/**
 * Do something in the Layouts dialog, then close it with Done. Done is pressed once the top bar
 * names the layout that is open then (`now`), not while a switch is still being drawn, and the
 * dialog has to be gone afterwards: a press that landed in a redraw (seen on a loaded CI runner)
 * is made again. A Done that does not close the dialog at all still fails here.
 */
export async function inLayouts(page: Page, now: string, act: (dialog: Locator) => Promise<void>) {
  await page.locator('.layout-switch').click();
  const dialog = page.getByRole('dialog', { name: 'Layouts' });
  await act(dialog);
  await expect(page.locator('.layout-switch-name')).toHaveText(now);
  await expect(async () => {
    if (await dialog.count()) await dialog.getByRole('button', { name: 'Done' }).click({ timeout: 2000 });
    await expect(dialog).toHaveCount(0, { timeout: 1000 });
  }).toPass();
}

export async function openSetup(page: Page, item: 'Bins' | 'Rack & shelves' | 'Placement rules' | 'Run setup again…') {
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
  await expect(dialogs(page)).toHaveCount(1);
}

/** The "Add a bin" button under a list of one's own bin sizes (in the setup, and under Custom bins in Setup → Bins): it adds a row. */
export const addBinButton = (page: Page): Locator => page.getByRole('button', { name: 'Add a bin', exact: true });

/** A built-in line under ADD ("ReadySpace", "AkroBins"): its heading and its cards. */
export const addGroup = (page: Page, name: string): Locator => page.getByRole('region', { name: 'Add bins' }).getByRole('group', { name, exact: true });
/** CUSTOM, in the left rail under ADD: the owner's own bin sizes, then the saved custom items. */
export const customPanel = (page: Page): Locator => page.getByRole('region', { name: 'Custom', exact: true });
/** The owner's own bin sizes under CUSTOM: one row each, with the same card as under ADD (`.bin-card-code`, `.bin-card-n`, `.bin-card-dims`). */
export const customBins = (page: Page): Locator => customPanel(page).getByRole('group', { name: 'Custom bins' });
/** Open "New" at the top of CUSTOM and choose "Bin size" or "Item". */
export async function customNew(page: Page, what: 'Bin size' | 'Item') {
  await customPanel(page).getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menu', { name: 'New' }).getByRole('menuitem', { name: new RegExp(`^${what}`) }).click();
}
/** Fill in the quick form for a bin size (CUSTOM → New → Bin size) and add it. */
export async function addBinSize(page: Page, code: string, [w, d, h]: [number | string, number | string, number | string], name?: string) {
  await customNew(page, 'Bin size');
  const form = page.getByRole('dialog', { name: 'Add a bin size' });
  await form.getByLabel('Code').fill(code);
  if (name) await form.getByLabel('Name (optional)').fill(name);
  await form.getByLabel('Width').fill(String(w));
  await form.getByLabel('Depth').fill(String(d));
  await form.getByLabel('Height').fill(String(h));
  await form.getByRole('button', { name: 'Add to Custom' }).click();
  await expect(form).toHaveCount(0);
}
/** The cards under ADD, all groups. */
/** The search box at the top of ADD: it narrows ADD and CUSTOM together. */
export const railSearch = (page: Page): Locator => page.getByRole('searchbox', { name: 'Find a size under Add and Custom' });
export const addCards = (page: Page): Locator => page.locator('.rail-add .bin-card');
/** The button at the top of ADD that opens the checklist of groups. */
export const addFilter = (page: Page): Locator => page.getByRole('button', { name: /^Bins shown under Add/ });
/** Tick or untick a group in ADD's checklist, and close the list again. */
export async function showGroup(page: Page, label: RegExp, on: boolean) {
  await addFilter(page).click();
  await page.getByRole('group', { name: 'Bins shown under Add' }).getByRole('checkbox', { name: label }).setChecked(on);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Bins shown under Add' })).toHaveCount(0);
}

/** A section of Setup → Bins: "Custom bins", "ReadySpace" or "AkroBins". */
export const binsSection = (page: Page, name: string): Locator => page.getByRole('dialog', { name: 'Bins' }).getByRole('region', { name, exact: true });
/** The row of a size in Setup → Bins, by its code. */
export const binRow = (page: Page, section: string, code: string): Locator =>
  binsSection(page, section).locator('tbody tr').filter({ has: page.locator(`input[aria-label="Code"][value="${code}"], .fixed-code:text-is("${code}")`) });

/** The bin registry as storage holds it right now; null when nothing was ever saved. */
export function savedBins(page: Page): Promise<BinRegistry | null> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), BINS_KEY);
}

/** Everything the app has saved, as storage holds it right now. */
export function savedStore(page: Page): Promise<{ activeId: string; layouts: Layout[] }> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORE_KEY);
}

/** Open Export → Backup & import. */
export async function openBackupTab(page: Page) {
  await page.getByRole('button', { name: 'Export' }).click();
  const tab = page.getByRole('tab', { name: 'Backup & import' });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** The active layout as storage holds it right now. */
export function savedLayout(page: Page): Promise<Layout> {
  return page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null');
    return s.layouts.find((l: { id: string }) => l.id === s.activeId);
  }, STORE_KEY);
}

/** Wait until the app has written a layout matching `check` to storage (saving is debounced). */
export async function expectSaved(page: Page, check: (l: Layout) => void) {
  await expect(async () => check(await savedLayout(page))).toPass();
}

/** How many bins are on shelves (custom items are not counted). */
export const binCount = (l: Layout) =>
  l.units.reduce((n, u) => n + u.shelves.reduce((m, s) => m + s.columns.reduce((k, c) => k + (isBin(c.things[0]) ? binsOf(c).length : 0), 0), 0), 0);

/** Screen pixels per inch of the shelf drawing. */
export function pxPerInch(page: Page): Promise<number> {
  return page.locator('.stage-host svg').evaluate((svg) => (svg as SVGSVGElement).getScreenCTM()!.a);
}

type Point = { x: number; y: number };

export async function centre(target: Locator): Promise<Point> {
  // The rail is one long scrolling column: what is pressed has to be in view first. Only scroll
  // if it is not: in Firefox, Playwright's scrolling moves a zoomed stage back to its left end
  // even for a bin in plain sight, which would move the very thing a test is measuring.
  if (!(await inSight(target))) await bringIntoSight(target);
  const b = await target.boundingBox();
  if (!b) throw new Error('element is not visible');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Is the middle of this element inside the window and inside every box around it that scrolls? */
function inSight(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const inside = (q: { left: number; right: number; top: number; bottom: number }) => x >= q.left && x <= q.right && y >= q.top && y <= q.bottom;
    if (!inside({ left: 0, top: 0, right: innerWidth, bottom: innerHeight })) return false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/auto|scroll/.test(s.overflowX + s.overflowY) && !inside(p.getBoundingClientRect())) return false;
    }
    return true;
  });
}

/**
 * Scroll each box around this element that scrolls, innermost first, to put its middle in that
 * box's middle, the way a hand would: Playwright's own scrolling of an element inside an SVG
 * sends Firefox's stage to its left end instead.
 */
async function bringIntoSight(target: Locator) {
  await target.evaluate((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (!/auto|scroll/.test(s.overflowX + s.overflowY)) continue;
      const r = el.getBoundingClientRect();
      const q = p.getBoundingClientRect();
      p.scrollBy({ left: r.left + r.width / 2 - (q.left + q.width / 2), top: r.top + r.height / 2 - (q.top + q.height / 2), behavior: 'instant' });
    }
  });
  if (!(await inSight(target))) await target.scrollIntoViewIfNeeded();
}

/**
 * Press on `from` and drag to `to` without releasing. The pointer moves in small
 * steps, like a hand would, so the app sees a real drag (it ignores moves under 4 px).
 */
export async function dragTo(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y - 8, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await expect(page.locator('.drag-ghost')).toBeVisible();
}

/** The bytes of a downloaded file. */
export async function readDownload(download: Download): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Uint8Array);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Do something that starts a download, and return the file's name and text. */
export async function downloadFrom(page: Page, action: () => Promise<unknown>): Promise<{ name: string; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), action()]);
  return { name: download.suggestedFilename(), text: new TextDecoder().decode(await readDownload(download)) };
}

/** Choose a file that exists only as text (a backup made in the test) in a file input, as if it had been picked from disk. */
export async function chooseFile(input: Locator, name: string, text: string) {
  await input.evaluate(
    (el, [fileName, body]) => {
      const picked = new DataTransfer();
      picked.items.add(new File([body], fileName, { type: 'application/json' }));
      (el as HTMLInputElement).files = picked.files;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [name, text] as const,
  );
}
