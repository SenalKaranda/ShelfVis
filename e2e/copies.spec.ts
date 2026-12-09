/**
 * Copies of a saved custom item: they follow it (name, size, colour, "Copies stack"), they stack
 * on each other where it says so, and what older versions saved is brought along. Also the badge
 * on anything turned.
 */
import type { Locator, Page } from '@playwright/test';
import { exportBackup, ALL_GROUPS } from '../src/model/backup';
import { binTypes } from '../src/model/bins';
import { exportJSON } from '../src/model/io';
import { addItem, newItem } from '../src/model/ops';
import { sized } from '../src/model/sized';
import type { Layout } from '../src/model/types';
import {
  BACKUP_KEY, backedUp, BINS_KEY, centre, chooseFile, DEMO, DEMO_BINS, dialogs, downloadFrom, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, LIBRARY_KEY, openBackupTab, openWith, railSearch,
  savedLayout, savedStore, SHELF, stageBins, stageColumns, STORE_KEY, test, toastButton, toastText, toasts,
} from './helpers';
import { isItem, binsOf, itemsOf, columnTurned } from '../src/model/rules';

type Entry = { id: string; label: string; w: number; d: number; h: number; color: string; stacks?: boolean };
const REAM: Entry = { id: 't-ream', label: 'Paper ream', w: 11, d: 8.5, h: 3, color: '#2563eb', stacks: true };
const CRATE: Entry = { id: 't-crate', label: 'Crate', w: 12, d: 12, h: 6, color: '#16a34a', stacks: true };
const LAMP: Entry = { id: 't-lamp', label: 'Lamp', w: 6, d: 6, h: 12, color: '#ca8a04' };

const custom = (page: Page) => page.locator('.rail-custom');
const entry = (page: Page, label: string) => custom(page).getByRole('button', { name: new RegExp(`^Place ${label}:`) });
const names = (page: Page) => custom(page).locator('.custom-name');
const tally = (page: Page, label: string) => custom(page).locator('.custom-row').filter({ hasText: label }).locator('.custom-n');
const savedLibrary = (page: Page): Promise<Entry[]> => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as Entry[], LIBRARY_KEY);
const confirm = (page: Page) => dialogs(page).last();
/** The columns that hold custom items, left to right. */
const itemCols = (columns: Layout['holding']) => columns.filter((c) => isItem(c.things[0])).sort((a, b) => a.x - b.x);
/** The columns of items on Unit 3 › Tier 2, left to right. */
const stacks = (l: Layout) => itemCols(l.units[2].shelves[2].columns);
const everyItem = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((s) => itemCols(s.columns))), ...itemCols(l.holding)].flatMap((c) => itemsOf(c));
const badges = (page: Page) => stageColumns(page).locator('[data-turned-badge]');
const importInput = (page: Page) => dialogs(page).getByLabel('File to import');

/** A copy of a saved item, as the app makes one. */
const copyOf = (e: Entry) => newItem({ label: e.label, w: e.w, d: e.d, h: e.h, color: e.color, link: e.id, ...(e.stacks ? { stacks: true } : {}) });

/** A layout with copies put on a shelf of it: `n` of each, stacked where the saved item says its copies stack. */
function withCopies(layout: Layout, unit: number, shelf: number, what: Array<[Entry, number]>): Layout {
  let l = sized(structuredClone(layout), binTypes(DEMO_BINS));
  const id = l.units[unit].shelves[shelf].id;
  for (const [e, n] of what) {
    let onto: string | null = null;
    for (let i = 0; i < n; i++) {
      const r = addItem(l, copyOf(e), id, onto);
      if (!r.ok) throw new Error(r.reason);
      l = r.layout;
      onto = r.select?.kind === 'column' ? r.select.columnId : r.select?.kind === 'item' ? l.units[unit].shelves[shelf].columns.find((c) => isItem(c.things[0]) && itemsOf(c).some((x) => x.id === (r.select as { itemId: string }).itemId))!.id : null;
    }
  }
  const { binTypes: _types, ...plain } = l;
  return plain;
}

/** Open the app with these layouts (the first one open) and these saved items. */
async function openStore(page: Page, layouts: unknown[], library: Entry[]) {
  await page.goto('/');
  await page.evaluate(
    ([storeKey, backupKey, binsKey, libKey, ls, b, r, lib]) => {
      localStorage.clear();
      localStorage.setItem(storeKey, JSON.stringify({ activeId: (ls[0] as { id: string }).id, layouts: ls }));
      localStorage.setItem(binsKey, JSON.stringify(r));
      localStorage.setItem(backupKey, JSON.stringify(b));
      localStorage.setItem(libKey, JSON.stringify(lib));
    },
    [STORE_KEY, BACKUP_KEY, BINS_KEY, LIBRARY_KEY, layouts, backedUp(0), DEMO_BINS, library] as const,
  );
  await page.reload();
  await expect(page.locator('.layout-switch-name')).toHaveText((layouts[0] as { name: string }).name);
}

/** The demo room with these saved items and nothing placed from them, on the empty Unit 3 › Tier 2. */
async function openEmptyShelf(page: Page, library: Entry[]) {
  await openStore(page, [DEMO], library);
  await gotoShelf(page, SHELF.U3_T2);
}

const boxOf = async (l: Locator) => (await l.boundingBox())!;
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

test.describe('copies that stack', () => {
  test('a click puts a copy on the stack of the same item while it has room; the option is off unless it is switched on', async ({ page }) => {
    await openEmptyShelf(page, [REAM, LAMP, CRATE]);
    for (let i = 0; i < 3; i++) await entry(page, 'Paper ream').click();
    // one column of three, each copy with an ID of its own
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(stageColumns(page).locator('[data-item-id]')).toHaveCount(3);
    await expect(inspector(page)).toContainText('Stack of 3');
    await expect(inspector(page).locator('.levels .level-id')).toHaveText(['I-009', 'I-008', 'I-007']);
    await expect(tally(page, 'Paper ream')).toHaveText('3');
    await expectSaved(page, (l) => {
      const [stack] = itemCols(l.units[2].shelves[2].columns);
      expect(itemsOf(stack).map((x) => [x.ref, x.link, x.stacks, x.h])).toEqual([['I-007', 't-ream', true, 3], ['I-008', 't-ream', true, 3], ['I-009', 't-ream', true, 3]]);
    });

    // the shelf is 17" clear with 0.5" headroom: five reams (15") fit, the sixth starts a stack beside
    for (let i = 0; i < 3; i++) await entry(page, 'Paper ream').click();
    await expectSaved(page, (l) => expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).length)).toEqual([5, 1]));
    await expect(inspector(page)).not.toContainText('Stack of');

    // a saved item whose copies do not stack: side by side, however often
    await page.keyboard.press('Escape');
    await entry(page, 'Lamp').click();
    await entry(page, 'Lamp').click();
    await expectSaved(page, (l) => expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).length)).toEqual([5, 1, 1, 1]));

    // a copy of another saved item does not go on this one's stack, even with that stack selected
    await stageColumns(page).locator('[data-item-id]').first().click();
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await entry(page, 'Crate').click();
    await expectSaved(page, (l) => {
      const cols = itemCols(l.units[2].shelves[2].columns);
      expect(cols.map((c) => itemsOf(c).length)).toEqual([5, 1, 1, 1, 1]);
      expect(cols.every((c) => new Set(itemsOf(c).map((x) => x.link)).size === 1)).toBe(true);
    });
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
  });

  test('dragged onto a stack of the same item it goes on top; onto anything else it lands beside', async ({ page }) => {
    await openStore(page, [withCopies(DEMO, 2, 2, [[REAM, 2], [LAMP, 1]])], [REAM, LAMP, CRATE]);
    await gotoShelf(page, SHELF.U3_T2);
    await expect(stageColumns(page)).toHaveCount(2);
    const stack = stageColumns(page).first();
    await railSearch(page).fill('ream');
    await dragTo(page, await centre(entry(page, 'Paper ream')), await centre(stack));
    await page.mouse.up();
    await expectSaved(page, (l) => expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).length)).toEqual([3, 1]));
    await page.keyboard.press('Escape');

    // a crate onto the reams, and a ream onto the lamp: beside them, nothing stacked
    await railSearch(page).fill('crate');
    await dragTo(page, await centre(entry(page, 'Crate')), await centre(stack));
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await railSearch(page).fill('ream');
    // aimed at the lamp's top (its upper half): too wide for it, so beside it. Aimed lower, it would be slid under the lamp.
    const lamp = (await stageColumns(page).filter({ hasText: 'Lamp' }).boundingBox())!;
    await dragTo(page, await centre(entry(page, 'Paper ream')), { x: lamp.x + lamp.width / 2, y: lamp.y + lamp.height / 4 });
    await expect(page.locator('.drag-ghost')).toContainText('Too wide for the top of the "Lamp"');
    await page.mouse.up();
    await expectSaved(page, (l) => {
      const cols = itemCols(l.units[2].shelves[2].columns);
      expect(cols.map((c) => itemsOf(c).length).sort((a, b) => a - b)).toEqual([1, 1, 1, 3]);
      expect(cols.every((c) => new Set(itemsOf(c).map((x) => x.link)).size === 1)).toBe(true);
    });
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
  });

  test('one copy is selected, edited and taken off on its own; Rotate turns the whole stack', async ({ page }) => {
    await openStore(page, [withCopies(DEMO, 2, 2, [[REAM, 3]])], [REAM]);
    await gotoShelf(page, SHELF.U3_T2);
    const copies = stageColumns(page).locator('[data-item-id]');
    await copies.nth(1).click();
    await expect(inspector(page).locator('.bin-id')).toHaveText('I-008');
    await expect(inspector(page).locator('.loc-code')).toHaveText('U3-T2-C1-L2');
    // contents are the copy's own: no question asked
    await inspector(page).getByPlaceholder('Type an item, press Enter').fill('letterhead');
    await page.keyboard.press('Enter');
    await expect(dialogs(page)).toHaveCount(0);
    await expectSaved(page, (l) => expect(itemsOf(itemCols(l.units[2].shelves[2].columns)[0]).map((x) => x.contents)).toEqual(['', 'letterhead', '']));

    // R with one copy selected: the stack turns as one, and says so
    await page.keyboard.press('Escape');
    await copies.nth(1).click();
    await page.keyboard.press('r');
    await expectSaved(page, (l) => {
      const [stack] = itemCols(l.units[2].shelves[2].columns);
      expect([columnTurned(stack), itemsOf(stack).length, itemsOf(stack).every((x) => x.w === 11 && x.d === 8.5)]).toEqual([true, 3, true]);
    });
    await expect(inspector(page).locator('[data-turned-note]')).toContainText('8.5″ across the front, 11″ deep');
    await expect(badges(page)).toHaveCount(1);

    // "Holding" takes this copy alone
    await inspector(page).getByRole('button', { name: 'Holding' }).click();
    await expectSaved(page, (l) => {
      expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).map((x) => x.ref))).toEqual([['I-007', 'I-009']]);
      expect(itemCols(l.holding).map((c) => itemsOf(c).map((x) => x.ref))).toEqual([['I-008']]);
    });
    // Delete with the whole stack selected takes the stack
    await copies.first().click();
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expect(inspector(page)).toContainText('Stack of 2');
    await page.keyboard.press('Delete');
    await expect(stageColumns(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(copies).toHaveCount(2);
  });

  test('Ctrl+D keeps to the selected stack: a full one gets its copy beside it, a ream alone gets one on it; neither goes on the stack made last', async ({ page }) => {
    await openEmptyShelf(page, [REAM]);
    // five reams fill a stack (15" of 16.5" clear): the sixth starts a stack of its own, on the right
    for (let i = 0; i < 6; i++) await entry(page, 'Paper ream').click();
    await expectSaved(page, (l) => expect(stacks(l).map((c) => itemsOf(c).length)).toEqual([5, 1]));
    const column = (id: string) => page.locator(`.stage-host svg > g[data-col-id="${id}"]`);

    // a copy from the full stack: on the floor next to it, not on the lone ream that has room
    const [full] = stacks(await savedLayout(page));
    await page.keyboard.press('Escape');
    await column(full.id).locator('[data-item-id]').first().click();
    await expect(inspector(page)).toContainText('Stack of 5');
    await page.keyboard.press('Control+d');
    await expect(toasts(page)).toHaveText('Duplicated.');
    await expectSaved(page, (l) => expect(stacks(l).map((c) => itemsOf(c).length)).toEqual([5, 1, 1]));

    // the ream in the middle stands alone: its copy goes on it, not on the one on the right, made last
    const middle = stacks(await savedLayout(page))[1];
    await page.keyboard.press('Escape');
    await column(middle.id).click();
    await expect(inspector(page)).not.toContainText('Stack of');
    await page.keyboard.press('Control+d');
    await expectSaved(page, (l) => {
      expect(stacks(l).map((c) => itemsOf(c).length)).toEqual([5, 2, 1]);
      expect(stacks(l)[1].id).toBe(middle.id);
    });
    await expect(inspector(page)).toContainText('Stack of 2');
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
  });

  test('"Copies stack" is chosen when the item is saved, and can be switched on later for every copy', async ({ page }) => {
    await openEmptyShelf(page, []);
    await custom(page).getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Item/ }).click();
    const form = dialogs(page);
    await form.getByLabel('Label').fill('Tile box');
    for (const [i, v] of [10, 10, 4].entries()) await form.locator('.dims input').nth(i).fill(String(v));
    // off unless asked for
    const option = form.getByRole('checkbox', { name: /Copies stack/ });
    await expect(option).not.toBeChecked();
    await form.getByRole('button', { name: 'Add to Unit 3 › Tier 2' }).click();
    expect((await savedLibrary(page))[0].stacks).toBeUndefined();
    await page.keyboard.press('Escape');
    await entry(page, 'Tile box').click();
    await expect(stageColumns(page)).toHaveCount(2);

    // switched on for the saved item (it has two copies: that is asked about), a third goes on top
    await page.keyboard.press('Escape');
    await custom(page).getByRole('button', { name: 'Edit saved item Tile box' }).click();
    await form.getByRole('checkbox', { name: /Copies stack/ }).check();
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(confirm(page)).toHaveAccessibleName('Update all 2 copies of “Tile box”?');
    await confirm(page).getByRole('button', { name: 'Update all' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    expect((await savedLibrary(page))[0].stacks).toBe(true);
    await stageColumns(page).last().click();
    await entry(page, 'Tile box').click();
    await expectSaved(page, (l) => expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).length)).toEqual([1, 2]));
  });
});

test.describe('the badge on what is turned', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`a turned stack and a turned item carry it, nothing else does, and it covers no label (${theme})`, async ({ page }) => {
      await openStore(page, [withCopies(DEMO, 2, 2, [[REAM, 3], [LAMP, 1]])], [REAM, LAMP]);
      await page.evaluate((t) => localStorage.setItem('shelfvis.theme', t), theme);
      await page.reload();
      await gotoShelf(page, SHELF.U1_T3);
      await expect(badges(page)).toHaveCount(0);
      // a bin stack
      await stageBins(page).filter({ hasText: 'Mice' }).click();
      await page.keyboard.press('r');
      await expect(badges(page)).toHaveCount(1);
      const turned = page.locator('.stage-host svg > g[data-col-id]').filter({ has: page.locator('[data-turned-badge]') });
      await expect(turned).toContainText('Mice');
      await expect(badges(page).locator('title')).toHaveText('Turned 90°');
      // big enough to see at the default zoom (16–18 px), and over none of the labels or IDs
      const badge = await boxOf(badges(page));
      expect(Math.min(badge.width, badge.height)).toBeGreaterThanOrEqual(16);
      expect(Math.max(badge.width, badge.height)).toBeLessThanOrEqual(19);
      for (const text of await stageColumns(page).locator('text').all()) expect(overlap(badge, await boxOf(text)), await text.textContent() ?? '').toBe(false);
      // zoomed in it grows, more slowly than the boxes do (about 31 px at 300 %), and still covers no label
      for (let i = 0; i < 8; i++) await page.keyboard.press('+');
      const big = await boxOf(badges(page));
      expect(Math.min(big.width, big.height)).toBeGreaterThan(24);
      expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(60);
      for (const text of await stageColumns(page).locator('text').all()) expect(overlap(big, await boxOf(text)), await text.textContent() ?? '').toBe(false);
      await page.keyboard.press('0');
      // it is drawn in a colour that stands out from what is behind it
      const seen = await badges(page).evaluate((g) => {
        const shapes = [...g.querySelectorAll<SVGElement>('circle, rect, path')].map((el) => getComputedStyle(el));
        return { fills: shapes.map((s) => s.fill).filter((f) => f !== 'none'), strokes: shapes.map((s) => s.stroke).filter((f) => f !== 'none') };
      });
      expect(seen.fills.length).toBeGreaterThan(0);
      expect(seen.strokes.length).toBeGreaterThan(0);
      expect(seen.fills[0]).not.toBe(seen.strokes[seen.strokes.length - 1]);
      // turned back, it is gone
      await page.keyboard.press('r');
      await expect(badges(page)).toHaveCount(0);

      // an item on its own, and a stack of copies
      await gotoShelf(page, SHELF.U3_T2);
      await stageColumns(page).filter({ hasText: 'Lamp' }).click();
      await page.keyboard.press('r');
      await expect(badges(page)).toHaveCount(1);
      await stageColumns(page).locator('[data-item-id]').first().click();
      await page.keyboard.press('r');
      await expect(badges(page)).toHaveCount(2);
      await page.keyboard.press('Escape');
      for (const b of await badges(page).all()) {
        const box = await boxOf(b);
        for (const text of await stageColumns(page).locator('text').all()) expect(overlap(box, await boxOf(text)), await text.textContent() ?? '').toBe(false);
      }
    });
  }

  test('the SVG export carries it too', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    await page.keyboard.press('r');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Export' }).click();
    const { text: svg } = await downloadFrom(page, () => dialogs(page).getByRole('button', { name: 'Download SVG (scalable)' }).click());
    expect(svg.match(/data-turned-badge/g)).toHaveLength(1);
    expect(svg).toContain('Turned 90°');
  });
});

/** Item columns the way version 4 wrote them. */
const v4Columns = (list: Layout['holding']) => list.map((c) => {
  if (!isItem(c.things[0])) return { id: c.id, kind: 'stack', x: c.x, bins: binsOf(c).map(({ kind: _kind, ...b }) => b) };
  const { kind: _kind, ...item } = itemsOf(c)[0];
  return { id: c.id, kind: 'item', x: c.x, item };
});

/** The demo room as version 4 wrote it: stacks of bins, one `item` to an item's column, no rule about smaller things. */
function demoV4(): Record<string, unknown> {
  const { freeStack: _free, ...settings } = DEMO.settings;
  return { ...DEMO, settings, version: 4, units: DEMO.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => ({ ...s, columns: v4Columns(s.columns) })) })), holding: v4Columns(DEMO.holding) };
}
/** Saved items that the demo room's own items match: the backpack exactly, the duffel bag with width and depth changed over. */
const BACKPACK: Entry = { id: 't-backpack', label: 'Backpack', w: 12, d: 8, h: 18, color: '#9333ea' };
const DUFFEL: Entry = { id: 't-duffel', label: 'Duffel bag', w: 11, d: 22, h: 11, color: '#65a30d' };
/** Every item of a layout as [column id, place, item id, permanent ID]. */
const places = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding].flatMap((c) => (isItem(c.things[0]) ? [[c.id, c.x, itemsOf(c)[0].id, itemsOf(c)[0].ref]] : []));

test.describe('what version 4 saved (one item to a column, no copies)', () => {
  test('from the browser: it opens in today’s shape, exact matches become copies, and the text from before is kept', async ({ page }) => {
    const v4 = demoV4();
    const original = JSON.stringify({ activeId: v4.id, layouts: [v4] });
    await page.goto('/');
    await page.evaluate(([storeKey, binsKey, backupKey, libKey, text, bins, b, lib]) => {
      localStorage.clear();
      localStorage.setItem(storeKey, text);
      localStorage.setItem(binsKey, JSON.stringify(bins));
      localStorage.setItem(backupKey, JSON.stringify(b));
      localStorage.setItem(libKey, JSON.stringify(lib));
    }, [STORE_KEY, BINS_KEY, BACKUP_KEY, LIBRARY_KEY, original, DEMO_BINS, backedUp(0), [BACKPACK, DUFFEL]] as const);
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');

    await expectSaved(page, (l) => {
      expect(l.version).toBe(6);
      // every item where it was, with its ID
      expect(places(l)).toEqual(places(DEMO));
      expect(l.lastRef).toEqual(DEMO.lastRef);
      const linked = everyItem(l).map((x) => [x.label, x.link]);
      expect(linked).toEqual([['Monitor (boxed)', undefined], ['Backpack', 't-backpack'], ['Work laptop', undefined], ['Spare laptop', undefined], ['Duffel bag', 't-duffel'], ['Printer', undefined]]);
      // the duffel bag was turned the old way (its own width and depth changed over): it is the saved size now, standing turned
      const duffel = itemCols(l.units[0].shelves[3].columns)[0];
      expect([itemsOf(duffel)[0].w, itemsOf(duffel)[0].d, columnTurned(duffel)]).toEqual([11, 22, true]);
    });
    // nothing moved, so nothing is wrong that was not
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key + '.before-v6'), STORE_KEY)).toBe(original);
    await expect(tally(page, 'Backpack')).toHaveText('1');
    await expect(tally(page, 'Duffel bag')).toHaveText('1');
    // the copy says so, and the turned one carries the badge
    await stageColumns(page).filter({ hasText: 'Backpack' }).click();
    await expect(inspector(page).locator('.link-note')).toContainText('Copy of “Backpack” in Custom · the only copy');
    await gotoShelf(page, SHELF.U1_T1);
    await expect(badges(page)).toHaveCount(1);

    // a second visit has nothing left to do
    const after = await page.evaluate((key) => localStorage.getItem(key), STORE_KEY);
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBe(after);
  });

  test('from a layout file: its items become copies of the saved items it brings, under the names they have here', async ({ page }) => {
    // here, the backpack is saved already, under another id
    await openStore(page, [DEMO], [{ ...BACKPACK, id: 't-mine' }]);
    // a file as version 4 exported it: the layout, the bin sizes it uses and the saved items
    const now = JSON.parse(exportJSON(sized(DEMO, binTypes(DEMO_BINS)), [BACKPACK, DUFFEL] as never)) as Record<string, unknown>;
    const file = JSON.stringify({ ...now, ...demoV4(), id: 'l-other', name: 'Old garage' });
    await openBackupTab(page);
    await chooseFile(importInput(page), 'old-garage.shelfvis.json', file);
    await expect(page.locator('.import-library')).toHaveText('The file also has 2 saved custom items: 1 of them will be added to Custom.');
    await page.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Old garage');
    await expect(names(page)).toHaveText(['Backpack', 'Duffel bag']);
    const library = await savedLibrary(page);
    expect(library[0].id).toBe('t-mine');
    await expectSaved(page, (l) => {
      expect(l.version).toBe(6);
      expect(places(l).map((p) => [p[1], p[3]])).toEqual(places(DEMO).map((p) => [p[1], p[3]]));
      expect(everyItem(l).filter((x) => x.link).map((x) => [x.label, x.link])).toEqual([['Backpack', 't-mine'], ['Duffel bag', library[1].id]]);
    });
    // the layout that was here is as it was: its own backpack was never a copy
    const store = await savedStore(page);
    expect(everyItem(store.layouts[0]).every((x) => x.link === undefined)).toBe(true);
  });

  test('from a full backup of version 3: restored, its layouts are linked the same way', async ({ page }) => {
    await openStore(page, [DEMO], []);
    const made = JSON.parse(exportBackup({ activeId: DEMO.id, layouts: [DEMO] }, DEMO_BINS, [BACKPACK], { theme: 'light', view: { shelfId: null, depth: false }, add: ALL_GROUPS }, new Date('2026-11-28T10:00:00Z'))) as Record<string, unknown>;
    const old = JSON.stringify({ ...made, version: 3, layouts: [demoV4()] });
    await openBackupTab(page);
    await chooseFile(importInput(page), 'shelfvis-backup-2026-11-28.json', old);
    await downloadFrom(page, () => dialogs(page).getByRole('button', { name: 'Replace everything' }).click());
    await expect(toastText(page).last()).toContainText('Replaced everything with the backup (1 layout).');
    await expectSaved(page, (l) => {
      expect(l.version).toBe(6);
      expect(places(l)).toEqual(places(DEMO));
      expect(everyItem(l).filter((x) => x.link).map((x) => [x.label, x.link])).toEqual([['Backpack', 't-backpack']]);
    });
    await expect(names(page)).toHaveText(['Backpack']);
  });

  test('a version-5 file with stacked copies imports with its stacks, pointing at the saved items here', async ({ page }) => {
    await openStore(page, [DEMO], [{ ...REAM, id: 't-here' }]);
    const theirs = withCopies({ ...DEMO, id: 'l-theirs', name: 'Office' }, 2, 2, [[REAM, 3], [LAMP, 1]]);
    const file = exportJSON(sized(theirs, binTypes(DEMO_BINS)), [REAM, LAMP] as never);
    await openBackupTab(page);
    await chooseFile(importInput(page), 'office.shelfvis.json', file);
    await page.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Office');
    const library = await savedLibrary(page);
    expect(library.map((e) => [e.id === 't-here', e.label, e.stacks])).toEqual([[true, 'Paper ream', true], [false, 'Lamp', undefined]]);
    await expectSaved(page, (l) => {
      const cols = itemCols(l.units[2].shelves[2].columns);
      expect(cols.map((c) => itemsOf(c).map((x) => x.link))).toEqual([['t-here', 't-here', 't-here'], [library[1].id]]);
    });
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
    await expect(tally(page, 'Paper ream')).toHaveText('3');
  });
});

/** The demo room with three reams (a stack) and a lamp on Unit 3 › Tier 2, and a garage with two reams on its Unit 1 › Top. */
const two = () => [
  withCopies(DEMO, 2, 2, [[REAM, 3], [LAMP, 1]]),
  withCopies({ ...structuredClone(DEMO), id: 'l-garage', name: 'Garage' }, 3, 2, [[REAM, 2]]),
];
const heights = (l: Layout) => everyItem(l).filter((x) => x.link === 't-ream').map((x) => x.h);

/** A pen box on the stack of reams on this shelf: something smaller on a flat top. */
function withPen(l: Layout, unit: number, shelf: number): Layout {
  const next = structuredClone(l);
  const stack = itemCols(next.units[unit].shelves[shelf].columns)[0];
  next.lastRef = { ...next.lastRef, item: next.lastRef.item + 1 };
  stack.things.push({ ...newItem({ label: 'Pen box', w: 6, d: 4, h: 2 }), ref: `I-${String(next.lastRef.item).padStart(3, '0')}` });
  return next;
}
/** The items on Unit 3 › Tier 2, stack by stack: name, saved item, nothing on top. */
const onU3T2 = (l: Layout) => itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).map((x) => [x.label, x.link ?? null, x.noTop ?? false]));
/** Every stack of reams or with the pen box, on a shelf or in Holding, as names ("(nothing on top)" where it says so). */
const reams = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((sh) => itemCols(sh.columns))), ...l.holding]
  .filter((c) => c.things.some((t) => t.label === 'Paper ream' || t.label === 'Pen box'))
  .map((c) => itemsOf(c).map((x) => `${x.label}${x.noTop ? ' (nothing on top)' : ''}`));

test.describe('changing a saved item that has copies', () => {

  test('the pencil under CUSTOM asks first: how many copies, in which layouts, and what would stop fitting in each; "Update all" changes them everywhere', async ({ page }) => {
    await openStore(page, two(), [REAM, LAMP]);
    await gotoShelf(page, SHELF.U3_T2);
    await custom(page).getByRole('button', { name: 'Edit saved item Paper ream' }).click();
    const form = dialogs(page).first();
    await form.getByLabel('Label').fill('Ream (A4)');
    await form.locator('.dims input').nth(2).fill('9');
    await form.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(confirm(page)).toHaveAccessibleName('Update all 5 copies of “Paper ream”?');
    await expect(confirm(page).locator('.copies-where li')).toHaveText(['“Demo storage room”: 3 copies (this layout)', '“Garage”: 2 copies']);
    // three at 9" are 27" on a 17" shelf; the garage's two are 18"
    await expect(confirm(page).locator('[data-new-problems]')).toHaveText('The change would cause 2 new problems: some things would no longer physically fit.');
    await expect(confirm(page).locator('.problems-where')).toHaveText(['In “Demo storage room”: 1 new problem', 'In “Garage”: 1 new problem']);
    await expect(confirm(page).locator('.problems li')).toHaveCount(2);
    await expect(confirm(page)).toContainText('Nothing is moved');

    // Cancel: nothing changed anywhere, and the form is still there with what was typed
    await confirm(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(form.getByLabel('Label')).toHaveValue('Ream (A4)');
    expect((await savedLibrary(page))[0]).toEqual(REAM);
    expect((await savedStore(page)).layouts.map(heights)).toEqual([[3, 3, 3], [3, 3]]);

    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await confirm(page).getByRole('button', { name: 'Update all' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('Updated "Ream (A4)" and its 5 copies.');
    await expect(names(page)).toHaveText(['Ream (A4)', 'Lamp']);
    // every copy, in both layouts, with its own ID and place; the lamp is not touched
    await expect.poll(async () => (await savedStore(page)).layouts.map(heights)).toEqual([[9, 9, 9], [9, 9]]);
    const store = await savedStore(page);
    expect(everyItem(store.layouts[0]).filter((x) => x.link).map((x) => [x.ref, x.label])).toEqual([['I-007', 'Ream (A4)'], ['I-008', 'Ream (A4)'], ['I-009', 'Ream (A4)'], ['I-010', 'Lamp']]);
    // the new problem is under Problems, and the stack is where it was
    await expect(page.locator('.rail-head .pill-err')).toHaveText('1');
    await expect(stageColumns(page)).toHaveCount(2);

    // not on Ctrl+Z (it is not a change to this layout); the message takes it back, everywhere
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();
    await toastButton(page, 'Undo').click();
    await expect(names(page)).toHaveText(['Paper ream', 'Lamp']);
    await expect.poll(async () => (await savedStore(page)).layouts.map(heights)).toEqual([[3, 3, 3], [3, 3]]);
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
  });

  test('in the inspector, a change to a copy asks: "Change all" goes through the saved item, "Only this one" makes the copy an item of its own', async ({ page }) => {
    // with "Smaller things on larger ones" off, a stack of items is copies of one saved item and nothing else
    await openStore(page, two().map((l) => ({ ...l, settings: { ...l.settings, freeStack: false } })), [REAM, LAMP]);
    await gotoShelf(page, SHELF.U3_T2);
    const copies = stageColumns(page).locator('[data-item-id]');
    await copies.nth(2).click();
    await expect(inspector(page).locator('.link-note')).toContainText('Copy of “Paper ream” in Custom · 5 copies');
    const height = inspector(page).getByLabel('Height');
    await height.fill('2');
    await height.press('Enter');
    await expect(confirm(page)).toHaveAccessibleName('Change all 5 copies, or only this one?');
    await expect(confirm(page).locator('.copies-where li')).toHaveText(['“Demo storage room”: 3 copies (this layout)', '“Garage”: 2 copies']);
    await expect(confirm(page).locator('[data-new-problems]')).toHaveText('The change causes no new problems.');
    await expect(confirm(page)).toContainText('Only this one changes this item alone. It then stops following the saved item');

    // all of them
    await confirm(page).getByRole('button', { name: 'Change all 5 copies' }).click();
    await expect(toastText(page).last()).toHaveText('Updated "Paper ream" and its 5 copies.');
    await expect.poll(async () => (await savedStore(page)).layouts.map(heights)).toEqual([[2, 2, 2], [2, 2]]);
    expect((await savedLibrary(page))[0].h).toBe(2);
    await toastButton(page, 'Undo').click();
    await expect.poll(async () => (await savedStore(page)).layouts.map(heights)).toEqual([[3, 3, 3], [3, 3]]);

    // only this one: it leaves the stack (it is no longer what the stack is made of) and says so
    await copies.nth(2).click();
    await height.fill('5');
    await height.press('Enter');
    await confirm(page).getByRole('button', { name: 'Only this one' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('This one no longer follows “Paper ream” in Custom: it is an item of its own now. The other 4 copies did not change. It was taken off the stack and stands beside it.');
    await expectSaved(page, (l) => {
      const cols = itemCols(l.units[2].shelves[2].columns);
      expect(cols.map((c) => itemsOf(c).map((x) => [x.ref, x.h, x.link]))).toContainEqual([['I-009', 5, undefined]]);
      expect(cols.map((c) => itemsOf(c).length).sort((a, b) => a - b)).toEqual([1, 1, 2]);
    });
    expect((await savedLibrary(page))[0]).toEqual(REAM);
    await expect(inspector(page).locator('.link-note')).toHaveCount(0);
    await expect(inspector(page).locator('.bin-id')).toHaveText('I-009');
    await expect(tally(page, 'Paper ream')).toHaveText('2');
    // that was a change to this layout: Ctrl+Z makes it a copy on the stack again
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expectSaved(page, (l) => expect(itemCols(l.units[2].shelves[2].columns).map((c) => itemsOf(c).map((x) => x.link))).toEqual([['t-ream', 't-ream', 't-ream'], ['t-lamp']]));
  });

  test('a copy’s name asks when the field is left; one that would make it another saved item can only be "Only this one"; Cancel changes nothing', async ({ page }) => {
    await openStore(page, two(), [REAM, LAMP, { ...REAM, id: 't-other', label: 'Ream (letter)' }]);
    await gotoShelf(page, SHELF.U3_T2);
    await stageColumns(page).filter({ hasText: 'Lamp' }).click();
    const title = inspector(page).locator('.title-input');
    await title.fill('Desk lamp');
    // typing alone asks nothing and changes nothing
    await expect(dialogs(page)).toHaveCount(0);
    await title.press('Enter');
    await expect(confirm(page)).toHaveAccessibleName('Change the saved item, or only this one?');
    await expect(confirm(page)).toContainText('which has no other copy');
    await confirm(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(title).toHaveValue('Lamp');
    expect((await savedLibrary(page))[1]).toEqual(LAMP);
    await expectSaved(page, (l) => expect(everyItem(l).filter((x) => x.link === 't-lamp').map((x) => x.label)).toEqual(['Lamp']));

    // a ream renamed to what another saved item is already
    await stageColumns(page).locator('[data-item-id]').first().click();
    await title.fill('Ream (letter)');
    await title.press('Enter');
    await expect(confirm(page)).toContainText('Another saved item is exactly like that already');
    await expect(confirm(page).getByRole('button', { name: 'Change all 5 copies' })).toBeDisabled();
    await confirm(page).getByRole('button', { name: 'Only this one' }).click();
    await expectSaved(page, (l) => expect(everyItem(l).filter((x) => x.label === 'Ream (letter)').map((x) => [x.ref, x.link])).toEqual([['I-007', undefined]]));
    expect((await savedLibrary(page)).map((e) => e.label)).toEqual(['Paper ream', 'Lamp', 'Ream (letter)']);
  });

  test('"Nothing goes on top of it" on a copy that carries something: "Only this one" moves that to Holding and the copy stays; "Change all" does so here, and lists the problem it leaves in the other layout', async ({ page }) => {
    const layouts = [
      withPen(withCopies(DEMO, 2, 2, [[REAM, 2]]), 2, 2),
      withPen(withCopies({ ...structuredClone(DEMO), id: 'l-garage', name: 'Garage' }, 3, 2, [[REAM, 2]]), 3, 2),
    ];
    /** What the demo room has in Holding to start with. */
    const held = DEMO.holding.flatMap((c) => c.things.map((t) => t.label));
    await openStore(page, layouts, [REAM, LAMP]);
    await gotoShelf(page, SHELF.U3_T2);
    const things = stageColumns(page).locator('[data-item-id]');
    await expect(things).toHaveCount(3);
    const noTop = inspector(page).locator('[data-no-top] input');

    // only this one: asked about twice (which copies, then what stands on it); the copy stays, the pen box goes to Holding
    await things.nth(1).click();
    await expect(inspector(page).locator('.link-note')).toContainText('Copy of “Paper ream” in Custom · 4 copies');
    await noTop.click();
    await expect(confirm(page)).toHaveAccessibleName('Change all 4 copies, or only this one?');
    await expect(confirm(page).locator('[data-cleared]')).toHaveText('In this layout 1 thing stands on copies of it: it goes to Holding, as one step you can undo.');
    await expect(confirm(page).locator('[data-new-problems]')).toHaveText('The change would cause 1 new problem: some things would no longer physically fit.');
    await expect(confirm(page).locator('.problems-where')).toHaveText(['In “Garage”: 1 new problem']);
    await expect(confirm(page)).toContainText('In the other layouts nothing is moved');
    await confirm(page).getByRole('button', { name: 'Only this one' }).click();
    await expect(confirm(page)).toHaveAccessibleName('1 thing stands on "Paper ream". Move it to Holding?');
    await confirm(page).getByRole('button', { name: 'Move to Holding' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('This one no longer follows “Paper ream” in Custom: it is an item of its own now. The other 3 copies did not change. 1 thing that stood on it was moved to Holding.');
    await expectSaved(page, (l) => {
      expect(onU3T2(l)).toEqual([[['Paper ream', 't-ream', false], ['Paper ream', null, true]]]);
      expect(l.holding.flatMap((c) => c.things.map((t) => t.label))).toEqual([...held, 'Pen box']);
    });
    expect((await savedLibrary(page))[0]).toEqual(REAM);
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
    // one change to this layout: Ctrl+Z puts it all back
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expectSaved(page, (l) => expect(onU3T2(l)).toEqual([[['Paper ream', 't-ream', false], ['Paper ream', 't-ream', false], ['Pen box', null, false]]]));

    // every copy: here the pen box goes to Holding; in the garage nothing moves, and the stack there is a problem
    await things.nth(1).click();
    await noTop.click();
    await confirm(page).getByRole('button', { name: 'Change all 4 copies' }).click();
    await expect(toastText(page).last()).toHaveText('Updated "Paper ream" and its 4 copies. 1 thing that stood on copies here was moved to Holding.');
    await expect.poll(async () => (await savedStore(page)).layouts.map(reams)).toEqual([
      [['Paper ream (nothing on top)', 'Paper ream (nothing on top)'], ['Pen box']],
      [['Paper ream (nothing on top)', 'Paper ream (nothing on top)', 'Pen box']],
    ]);
    expect((await savedLibrary(page))[0]).toEqual({ ...REAM, noTop: true });
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);

    // the message's Undo takes back all of it: the saved item as it was, and the pen box back on the copy it stood on
    await toastButton(page, 'Undo').last().click();
    await expect.poll(async () => (await savedStore(page)).layouts.map(reams)).toEqual([
      [['Paper ream', 'Paper ream', 'Pen box']],
      [['Paper ream', 'Paper ream', 'Pen box']],
    ]);
    expect((await savedLibrary(page))[0]).toEqual(REAM);
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
  });

  test('deleting it says where its copies are and that they stay; Undo makes them copies again', async ({ page }) => {
    await openStore(page, two(), [REAM, LAMP]);
    await gotoShelf(page, SHELF.U3_T2);
    await custom(page).getByRole('button', { name: 'Delete saved item Paper ream' }).click();
    await expect(confirm(page)).toHaveAccessibleName('Delete “Paper ream” from Custom?');
    await expect(confirm(page).locator('.copies-where li')).toHaveText(['“Demo storage room”: 3 copies (this layout)', '“Garage”: 2 copies']);
    await expect(confirm(page)).toContainText('The copies stay where they are, with their sizes, contents and IDs. They stop following a saved item');
    await confirm(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(names(page)).toHaveText(['Paper ream', 'Lamp']);

    await custom(page).getByRole('button', { name: 'Delete saved item Paper ream' }).click();
    await confirm(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(toastText(page).last()).toHaveText('Deleted "Paper ream" from Custom. Its 5 copies stay where they are, as items of their own.');
    await expect(names(page)).toHaveText(['Lamp']);
    // they are where they were, in both layouts, and follow nothing; the stack is still a stack, and nothing is wrong
    await expect.poll(async () => (await savedStore(page)).layouts.map((l) => everyItem(l).filter((x) => x.label === 'Paper ream').map((x) => x.link))).toEqual([[undefined, undefined, undefined], [undefined, undefined]]);
    await expect(stageColumns(page).locator('[data-item-id]')).toHaveCount(3);
    await expect(page.locator('.rail-head .pill-err')).toHaveCount(0);
    await stageColumns(page).locator('[data-item-id]').first().click();
    await expect(inspector(page).locator('.link-note')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await toastButton(page, 'Undo').click();
    await expect(names(page)).toHaveText(['Paper ream', 'Lamp']);
    await expect.poll(async () => (await savedStore(page)).layouts.map((l) => everyItem(l).filter((x) => x.label === 'Paper ream').map((x) => x.link))).toEqual([['t-ream', 't-ream', 't-ream'], ['t-ream', 't-ream']]);
    await expect(tally(page, 'Paper ream')).toHaveText('3');
    await expectShelf(page, 'Unit 3', 'T2');
  });
});
