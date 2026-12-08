import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { Layout } from '../src/model/types';
import demoLayout from './fixtures/demo.shelfvis.json' with { type: 'json' };

/** Keys the app keeps in localStorage. */
export const STORE_KEY = 'shelfvis.v1';
const HELP_KEY = 'shelfvis.help-seen';

/** The demo room: 4 units × 4 shelves, bins and items on Unit 1 and Unit 2 › T3, one stack in holding. */
export const DEMO = demoLayout as unknown as Layout;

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

/** Open the app as a brand-new visitor (empty storage, so the first-run help is showing). */
export async function openFresh(page: Page) {
  await page.goto('/');
  await expect(page.locator('.app')).toBeVisible();
}

/** Open the app with one saved layout (the demo room unless given) and the first-run help already dismissed. */
export async function openWith(page: Page, layout: Layout = DEMO) {
  await page.goto('/');
  await page.evaluate(
    ([storeKey, helpKey, l]) => {
      localStorage.clear();
      localStorage.setItem(helpKey, '1');
      localStorage.setItem(storeKey, JSON.stringify({ activeId: l.id, layouts: [l] }));
    },
    [STORE_KEY, HELP_KEY, layout] as const,
  );
  await page.reload();
  await expect(page.locator('.layout-switch-name')).toHaveText(layout.name);
}

/** Open the app with the default empty room and the first-run help already dismissed. */
export async function openEmpty(page: Page) {
  await page.goto('/');
  await page.evaluate((helpKey) => {
    localStorage.clear();
    localStorage.setItem(helpKey, '1');
  }, HELP_KEY);
  await page.reload();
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
export const depthToggle = (page: Page): Locator => page.getByRole('button', { name: 'Depth', exact: true });
export const shelfSettings = (page: Page): Locator => page.getByRole('dialog', { name: 'Shelf settings' });
export async function openShelfSettings(page: Page) {
  await page.getByRole('button', { name: /^Shelf settings/ }).click();
  await expect(shelfSettings(page)).toBeVisible();
}
export const dialogs = (page: Page): Locator => page.getByRole('dialog');

export async function openSetup(page: Page, item: 'Bin sizes' | 'Rack & shelves' | 'Placement rules') {
  await page.getByRole('button', { name: 'Setup' }).click();
  await page.getByRole('menuitem', { name: item }).click();
  await expect(dialogs(page)).toHaveCount(1);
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
  l.units.reduce((n, u) => n + u.shelves.reduce((m, s) => m + s.columns.reduce((k, c) => k + (c.kind === 'stack' ? c.bins.length : 0), 0), 0), 0);

export const columnCount = (l: Layout) => l.units.reduce((n, u) => n + u.shelves.reduce((m, s) => m + s.columns.length, 0), 0);

/** Screen pixels per inch of the shelf drawing. */
export function pxPerInch(page: Page): Promise<number> {
  return page.locator('.stage-host svg').evaluate((svg) => (svg as SVGSVGElement).getScreenCTM()!.a);
}

type Point = { x: number; y: number };

export async function centre(target: Locator): Promise<Point> {
  const b = await target.boundingBox();
  if (!b) throw new Error('element is not visible');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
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
