/**
 * CUSTOM: the library of saved custom items in the left rail. One list per browser, shared by
 * every layout. Each one placed from an entry is a copy of it, with an ID, contents and notes of
 * its own, that takes its name, size and colour from the saved item (see copies.spec.ts).
 */
import type { Page } from '@playwright/test';
import type { Column } from '../src/model/types';
import {
  centre, DEMO, customNew, railSearch, dialogs, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, openWith, pxPerInch, SHELF, stageColumns, test, toastButton, toasts, toastText,
} from './helpers';
import { itemsOf, isItem } from '../src/model/rules';

const LIBRARY_KEY = 'shelfvis.custom.v1';
const MONITOR = { id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#0d9488' };
const LAPTOP = { id: 't-laptop', label: 'Work laptop', w: 14, d: 10, h: 1, color: '#475569' };
const TOOLBOX = { id: 't-toolbox', label: 'Toolbox', w: 20, d: 9, h: 9, color: '#dc2626' };
type Entry = typeof MONITOR;

const custom = (page: Page) => page.locator('.rail-custom');
const entries = (page: Page) => custom(page).locator('.custom-row');
const entry = (page: Page, label: string) => custom(page).getByRole('button', { name: new RegExp(`^Place ${label}:`) });
const names = (page: Page) => custom(page).locator('.custom-name');
const savedLibrary = (page: Page): Promise<Entry[]> => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as Entry[], LIBRARY_KEY);
/** The custom items of a saved shelf, left to right. */
const itemsOn = (columns: Column[]) => columns.filter((c) => isItem(c.things[0])).sort((a, b) => a.x - b.x);

/** Open the demo room in a browser that already has these saved items. */
async function openWithLibrary(page: Page, library: Entry[]) {
  await openWith(page);
  await page.evaluate(([key, lib]) => localStorage.setItem(key, JSON.stringify(lib)), [LIBRARY_KEY, library] as const);
  await page.reload();
  await expect(entries(page)).toHaveCount(library.length);
}

/** Open the item dialog from CUSTOM and fill it in. */
async function fillNewItem(page: Page, label: string, [w, d, h]: [number, number, number]) {
  await customNew(page, 'Item');
  const form = dialogs(page);
  await expect(form).toContainText('Add a custom item');
  await form.getByLabel('Label').fill(label);
  const dims = form.locator('.dims input');
  for (const [i, v] of [w, d, h].entries()) await dims.nth(i).fill(String(v));
  return form;
}

test.describe('the Custom library', () => {
  test('starts empty, with a line that says what it is for', async ({ page }) => {
    await openWith(page);
    await expect(page.getByRole('region', { name: 'Custom', exact: true })).toBeVisible();
    await expect(custom(page).locator('.custom-empty')).toHaveText('Your own bins and saved items.');
    await expect(entries(page)).toHaveCount(0);
    // in the rail, under ADD
    const add = (await page.getByRole('region', { name: 'Add bins' }).boundingBox())!;
    const box = (await custom(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(add.y + add.height);
    expect(await savedLibrary(page)).toEqual([]);
  });

  test('an item made with "Save to Custom" ticked is placed and saved; it is still there after a reload', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U3_T2);
    const form = await fillNewItem(page, 'Toolbox', [20, 9, 9]);
    // from CUSTOM, saving is what the dialog expects
    await expect(form.getByRole('checkbox', { name: /Save to Custom/ })).toBeChecked();
    await form.getByRole('button', { name: 'Add to Unit 3 › Tier 2' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('Added "Toolbox" and saved it to Custom.');

    // placed, and selected
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(inspector(page).locator('.title-input')).toHaveValue('Toolbox');
    await expect(inspector(page).locator('.link-note')).toContainText('Copy of “Toolbox” in Custom · the only copy');
    // saved: colour, label and size
    await expect(entries(page)).toHaveCount(1);
    await expect(names(page)).toHaveText(['Toolbox']);
    await expect(custom(page).locator('.custom-dims')).toHaveText(['20×9×9']);
    await expect(entry(page, 'Toolbox')).toHaveAccessibleName('Place Toolbox: 20 by 9 by 9 inches. 1 copy in this layout');
    // a tooltip says what the ones placed are
    await expect(entry(page, 'Toolbox')).toHaveAttribute('title', /Each one you place is a copy with its own ID, contents and notes\. Copies follow the saved item/);
    expect(await savedLibrary(page)).toMatchObject([{ label: 'Toolbox', w: 20, d: 9, h: 9, color: '#475569' }]);

    // under its own key, not in the layout
    await expectSaved(page, (l) => expect(JSON.stringify(l)).not.toContain('customLibrary'));
    await page.reload();
    await expect(names(page)).toHaveText(['Toolbox']);
    await expectShelf(page, 'Unit 3', 'T2');
    await expect(stageColumns(page)).toHaveCount(1);
  });

  test('with the box unticked the item is only placed; the same item is never saved twice', async ({ page }) => {
    await openWithLibrary(page, [TOOLBOX]);
    await gotoShelf(page, SHELF.U3_T2);
    let form = await fillNewItem(page, 'One-off crate', [10, 10, 10]);
    await form.getByRole('checkbox', { name: /Save to Custom/ }).uncheck();
    await form.getByRole('button', { name: 'Add to Unit 3 › Tier 2' }).click();
    await expect(toastText(page).last()).toHaveText('Added "One-off crate".');
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(names(page)).toHaveText(['Toolbox']);

    // an item just like a saved one (label, size, colour): placed, but the list does not grow
    form = await fillNewItem(page, 'Toolbox', [20, 9, 9]);
    await form.getByRole('button', { name: 'Red', exact: true }).click();
    await form.getByRole('button', { name: 'Add to holding area' }).click();
    await expect(toastText(page).last()).toHaveText('"Toolbox" is in the holding area. Drag it onto a shelf.');
    await expect(names(page)).toHaveText(['Toolbox']);
    // a different size of it is another item
    form = await fillNewItem(page, 'Toolbox', [20, 9, 12]);
    await form.getByRole('button', { name: 'Red', exact: true }).click();
    await form.getByRole('button', { name: 'Add to holding area' }).click();
    await expect(names(page)).toHaveText(['Toolbox', 'Toolbox']);
    await expect(custom(page).locator('.custom-dims')).toHaveText(['20×9×9', '20×9×12']);
  });

  test('a click places a copy on the shelf in view, selected; a second click places another', async ({ page }) => {
    await openWithLibrary(page, [MONITOR, LAPTOP]);
    await gotoShelf(page, SHELF.U3_T2);
    await entry(page, 'Work laptop').click();
    await expect(stageColumns(page)).toHaveCount(1);
    const title = inspector(page).locator('.title-input');
    await expect(title).toHaveValue('Work laptop');
    // it has the saved item's name already: nothing waits to be typed, and the keyboard stays with the shelf
    await expect(title).not.toBeFocused();
    await expect(inspector(page).locator('.bin-id')).toHaveText('I-007');
    await expect(entry(page, 'Work laptop')).toHaveAccessibleName(/1 copy in this layout$/);

    await entry(page, 'Work laptop').click();
    await expect(stageColumns(page)).toHaveCount(2);
    await expect(title).toHaveValue('Work laptop');
    await expect(inspector(page).locator('.bin-id')).toHaveText('I-008');
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Work laptop']);

    await expectSaved(page, (l) => {
      const placed = itemsOn(l.units[2].shelves[2].columns);
      // two copies, each with an ID of its own, side by side on the floor (this item's copies do not stack)
      expect(placed.map((c) => [itemsOf(c)[0].label, itemsOf(c)[0].link])).toEqual([['Work laptop', 't-laptop'], ['Work laptop', 't-laptop']]);
      expect(placed.map((c) => itemsOf(c)[0].ref)).toEqual(['I-007', 'I-008']);
      expect(itemsOf(placed[0])[0]).toMatchObject({ w: 14, d: 10, h: 1, color: '#475569' });
      expect(placed[1].x).toBeGreaterThanOrEqual(placed[0].x + 14);
      expect(l.units[2].shelves[2].columns).toHaveLength(2);
    });
    // each click is one step of the layout's undo; the library is not part of it
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Work laptop']);
  });

  test('where it does not fit, a click says why and places nothing', async ({ page }) => {
    await openWithLibrary(page, [{ ...MONITOR, label: 'Floor lamp', h: 60 }]);
    await gotoShelf(page, SHELF.U3_T2);
    await entry(page, 'Floor lamp').click();
    await expect(toastText(page).last()).toContainText('Too tall');
    await expect(stageColumns(page)).toHaveCount(0);
  });

  test('a saved item can be dragged onto the shelf, onto a shelf on the room map, and into holding', async ({ page }) => {
    await openWithLibrary(page, [MONITOR, LAPTOP]);
    await gotoShelf(page, SHELF.U3_T2);
    const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
    const inch = await pxPerInch(page);

    // onto the shelf: it lands where it is dropped (grabbed by its middle), selected
    await dragTo(page, await centre(entry(page, 'Dell 27in monitor')), { x: front.x + 40 * inch, y: front.y + front.height - 30 });
    await expect(page.locator('.drag-ghost')).toContainText('Dell 27in monitor');
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(inspector(page).locator('.title-input')).toHaveValue('Dell 27in monitor');
    await expectSaved(page, (l) => {
      const [monitor] = itemsOn(l.units[2].shelves[2].columns);
      expect(itemsOf(monitor)[0]).toMatchObject({ label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#0d9488', ref: 'I-007', link: 't-monitor' });
      expect(Math.abs(monitor.x - 28)).toBeLessThanOrEqual(0.5);
    });

    // onto a shelf on the room map: the view stays, and a message offers to go there
    await railSearch(page).fill('laptop');
    await dragTo(page, await centre(entry(page, 'Work laptop')), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U4_T1)));
    await page.mouse.up();
    await expect(toastText(page).last()).toHaveText('Added to Unit 4 › Tier 1');
    await expectShelf(page, 'Unit 3', 'T2');
    await expectSaved(page, (l) => expect(itemsOn(l.units[3].shelves[3].columns).map((c) => itemsOf(c)[0].label)).toEqual(['Work laptop']));

    // into holding
    const held = page.locator('.hold-card');
    const before = await held.count();
    await dragTo(page, await centre(entry(page, 'Work laptop')), await centre(page.locator('[data-hold-zone]')));
    await page.mouse.up();
    await expect(held).toHaveCount(before + 1);
    await expect(held.last()).toContainText('Work laptop');
    // nothing left the library
    await railSearch(page).fill('');
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Work laptop']);
  });

  test('deleting a saved item with no copies needs no asking, and Undo on the message puts it back where it was', async ({ page }) => {
    await openWithLibrary(page, [MONITOR, LAPTOP, TOOLBOX]);
    await custom(page).getByRole('button', { name: 'Delete saved item Work laptop' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Toolbox']);
    await expect(toastText(page).last()).toHaveText('Deleted "Work laptop" from Custom.');
    expect((await savedLibrary(page)).map((e) => e.label)).toEqual(['Dell 27in monitor', 'Toolbox']);
    // not a change to the layout: there is nothing for the layout's own Undo
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();

    await toastButton(page, 'Undo').click();
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Work laptop', 'Toolbox']);
    await expect(toasts(page)).toHaveCount(0);
    expect(await savedLibrary(page)).toEqual([MONITOR, LAPTOP, TOOLBOX]);
    await page.reload();
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Work laptop', 'Toolbox']);
  });

  test('a saved item with no copies is changed without asking; it cannot be turned into another saved item', async ({ page }) => {
    await openWithLibrary(page, [MONITOR, LAPTOP]);
    await custom(page).getByRole('button', { name: 'Edit saved item Work laptop' }).click();
    const form = dialogs(page);
    await expect(form).toContainText('Edit saved item');
    await expect(form).toContainText('This changes the saved item, and every copy of it on your shelves, in every layout.');
    await expect(form.getByLabel('Label')).toHaveValue('Work laptop');
    await form.getByLabel('Label').fill('Old laptop');
    await form.locator('.dims input').nth(2).fill('1.5');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('Saved "Old laptop".');
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Old laptop']);
    await expect(custom(page).locator('.custom-dims').nth(1)).toHaveText('14×10×1.5');

    // it cannot be turned into a copy of another saved item
    await custom(page).getByRole('button', { name: 'Edit saved item Old laptop' }).click();
    await form.getByLabel('Label').fill('Dell 27in monitor');
    for (const [i, v] of [24, 8, 16].entries()) await form.locator('.dims input').nth(i).fill(String(v));
    await form.getByRole('button', { name: 'Teal', exact: true }).click();
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(toastText(page).last()).toHaveText('Another saved item is exactly like that.');
    await expect(dialogs(page)).toHaveCount(1);
  });

  test('an item on a shelf can be saved from the inspector: it becomes the first copy of what was saved', async ({ page }) => {
    await openWith(page);
    await stageColumns(page).filter({ hasText: 'Backpack' }).click();
    await inspector(page).getByRole('button', { name: 'Save to Custom' }).click();
    await expect(toastText(page).last()).toHaveText('Saved "Backpack" to Custom. This item now follows it.');
    await expect(names(page)).toHaveText(['Backpack']);
    await expect(custom(page).locator('.custom-dims')).toHaveText(['12×8×18']);
    // once saved, the inspector says so instead of offering it again
    await expect(inspector(page).getByRole('button', { name: 'Save to Custom' })).toHaveCount(0);
    await expect(inspector(page).locator('.link-note')).toContainText('Copy of “Backpack” in Custom · the only copy');
    // the item itself is what it was, but for the link
    const saved = await savedLibrary(page);
    await expectSaved(page, (l) => {
      const [was] = itemsOn(DEMO.units[0].shelves[0].columns).filter((c) => itemsOf(c)[0].label === 'Backpack');
      const now = itemsOn(l.units[0].shelves[0].columns).find((c) => c.id === was.id)!;
      expect(now).toEqual({ ...was, things: [{ ...was.things[0], link: saved[0].id }] });
    });
    // turned, it is still the saved item's copy: turning is where it stands, not what it is
    await inspector(page).getByRole('button', { name: 'Rotate' }).click();
    await expect(inspector(page).locator('.link-note')).toBeVisible();
    // and it is one step of the layout's undo: undone, the item stands alone again (the saved item stays)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await stageColumns(page).filter({ hasText: 'Backpack' }).click();
    await expect(inspector(page).getByRole('button', { name: /Follow the saved item|Save to Custom/ })).toBeVisible();
    await expect(names(page)).toHaveText(['Backpack']);
  });

  test('is the same list in every layout', async ({ page }) => {
    await openWithLibrary(page, [LAPTOP]);
    await page.locator('.layout-switch').click();
    await dialogs(page).getByRole('button', { name: 'New layout (same shelves)' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(names(page)).toHaveText(['Work laptop']);

    // placed here it starts this layout's own numbering
    await entry(page, 'Work laptop').click();
    await expect(inspector(page).locator('.bin-id')).toHaveText('I-001');
    // saved here, it is there in the other layout too
    const form = await fillNewItem(page, 'Toolbox', [20, 9, 9]);
    await form.getByRole('button', { name: 'Add to holding area' }).click();
    await expect(names(page)).toHaveText(['Work laptop', 'Toolbox']);

    await page.locator('.layout-switch').click();
    await dialogs(page).getByRole('button', { name: 'Demo storage room', exact: true }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(names(page)).toHaveText(['Work laptop', 'Toolbox']);
    // and neither layout holds the list itself
    const store = await page.evaluate(() => localStorage.getItem('shelfvis.v1') ?? '');
    expect(store).not.toContain('customLibrary');
  });

  test('travels in the backup file: importing adds the saved items that are not here yet', async ({ page }, testInfo) => {
    await openWithLibrary(page, [MONITOR, LAPTOP]);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    await expect(dialogs(page)).toContainText('A file with just “Demo storage room”, the bin sizes it uses and your 2 saved custom items');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download this layout (.json)' }).click()]);
    const file = testInfo.outputPath('backup.shelfvis.json');
    await download.saveAs(file);
    await dialogs(page).getByRole('button', { name: 'Close' }).click();

    // meanwhile, here: one deleted, another saved
    await custom(page).getByRole('button', { name: 'Delete saved item Work laptop' }).click();
    const form = await fillNewItem(page, 'Toolbox', [20, 9, 9]);
    await form.getByRole('button', { name: 'Add to holding area' }).click();
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Toolbox']);

    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    await page.locator('input[type=file]').setInputFiles(file);
    await expect(page.locator('.import-ok')).toContainText('Ready to import Demo storage room: 4 units');
    await expect(page.locator('.import-library')).toHaveText('The file also has 2 saved custom items: 1 of them will be added to Custom.');
    await page.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Demo storage room" as a new layout. 1 saved item added to Custom.');
    // the ones that were here stay as they are; the missing one is back, once
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Toolbox', 'Work laptop']);
    // the imported layout is the layout: same shelves, and no list inside it
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(16);
    await expectSaved(page, (l) => {
      expect(l.units).toEqual(DEMO.units);
      expect(JSON.stringify(l)).not.toContain('customLibrary');
    });

    // the same file again: nothing new to add
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    await page.locator('input[type=file]').setInputFiles(file);
    await expect(page.locator('.import-library')).toHaveText('The file also has 2 saved custom items: all of them are in Custom already.');
    await page.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Demo storage room" as a new layout.');
    await expect(names(page)).toHaveText(['Dell 27in monitor', 'Toolbox', 'Work laptop']);
  });

  test('a backup from before there was a library imports as it always did', async ({ page }, testInfo) => {
    await openWithLibrary(page, [LAPTOP]);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    await page.locator('input[type=file]').setInputFiles(`${testInfo.project.testDir}/fixtures/demo.shelfvis.json`);
    await expect(page.locator('.import-ok')).toContainText('Ready to import Demo storage room: 4 units');
    await expect(page.locator('.import-library')).toHaveCount(0);
    await page.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Demo storage room" as a new layout.');
    await expect(names(page)).toHaveText(['Work laptop']);
  });

  test('a long list is part of the one scrolling rail: the last entry is reached by scrolling it, and by the search', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const many = Array.from({ length: 14 }, (_, i) => ({ ...LAPTOP, id: `t-${i}`, label: `Thing ${i + 1}`, w: 6 + i }));
    await openWithLibrary(page, many);
    const rail = page.locator('.rail');
    expect(await rail.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollHeight > el.clientHeight)).toBe(true);
    const list = custom(page).locator('.custom-list');
    expect(await list.evaluate((el) => el.scrollHeight === el.clientHeight)).toBe(true);
    await expect(entry(page, 'Thing 14')).not.toBeInViewport();
    await gotoShelf(page, SHELF.U3_T2);
    await entry(page, 'Thing 14').scrollIntoViewIfNeeded();
    await expect(entry(page, 'Thing 14')).toBeInViewport({ ratio: 1 });
    // CUSTOM's heading, with "New", is at the top of the rail while its rows are in view
    await expect(custom(page).getByRole('button', { name: 'New', exact: true })).toBeInViewport({ ratio: 1 });
    await entry(page, 'Thing 14').click();
    await expect(stageColumns(page)).toHaveCount(1);
    // the search finds it without scrolling
    await rail.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
    await railSearch(page).fill('19x10');
    await expect(names(page)).toHaveText(['Thing 14']);
    await expect(entry(page, 'Thing 14')).toBeInViewport({ ratio: 1 });
  });

  test.describe('in a window narrower than a laptop', () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    test('dragging a saved item out of the drawer gets the drawer out of the way', async ({ page }) => {
      await openWithLibrary(page, [LAPTOP]);
      await page.getByRole('button', { name: 'Room map' }).click();
      await gotoShelf(page, SHELF.U3_T2);
      await page.getByRole('button', { name: 'Room map' }).click();
      const from = await centre(entry(page, 'Work laptop'));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 12, from.y - 8, { steps: 3 });
      await expect(page.locator('.drag-ghost')).toBeVisible();
      await expect(page.locator('.rail')).toBeHidden();
      const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
      await page.mouse.move(front.x + 80, front.y + front.height - 10, { steps: 8 });
      await page.mouse.up();
      await expect(stageColumns(page)).toHaveCount(1);
    });
  });
});
