/**
 * Bin sizes: the built-in catalog (ReadySpace, AkroBins) and Custom bins, the same in every layout.
 * What ADD shows, what Setup → Bins can change, and what happens to data and files from before
 * sizes were built in.
 */
import type { Locator, Page } from '@playwright/test';
import { ALL_GROUPS, buildBackup, type BackupFile } from '../src/model/backup';
import type { BinRegistry } from '../src/model/bins';
import type { Column, Layout } from '../src/model/types';
import {
  addBinButton, addBinSize, addCard, addCards, addFilter, addGroup, backedUp, BACKUP_KEY, binRow, binsSection, centre, chooseFile, customBins, customNew, customPanel, DEMO, DEMO_BINS, DEMO_BINS_TOTE, dialogs,
  downloadFrom, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, LIBRARY_KEY, openBackupTab, openSetup, openWith, savedBins, savedStore, setup, SHELF, showGroup, stageBins, STORE_KEY, test, toastButton,
  toastText, TOTE, VIEW_KEY,
} from './helpers';
import demoV2 from './fixtures/demo-v2.shelfvis.json' with { type: 'json' };

const checklist = (page: Page) => page.getByRole('group', { name: 'Bins shown under Add' });
const banner = (page: Page) => page.getByLabel('What happened to your bin sizes');
const pane = (page: Page) => dialogs(page).locator('.export-pane');
const importInput = (page: Page) => dialogs(page).getByLabel('File to import');
const planned = (page: Page, code: string) => addCard(page, code).locator('.bin-card-n');
const columns = (l: Layout): Column[] => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding];
/** Every stack as [size, where along the shelf, the permanent IDs of its bins]. An older layout names the size on the stack, not on its bins. */
const stacks = (l: Layout) => columns(l).flatMap((c) => (c.kind === 'stack' ? [[c.bins[0].typeId ?? (c as { typeId?: string }).typeId, c.x, c.bins.map((b) => `${b.id} ${b.ref}`).join(',')]] : []));

/** "New layout (same shelves)": an empty copy of the room, which is then the one that is open. */
async function newLayout(page: Page, name = 'Layout 2') {
  await page.locator('.layout-switch').click();
  await dialogs(page).getByRole('button', { name: 'New layout (same shelves)' }).click();
  await dialogs(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.layout-switch-name')).toHaveText(name);
}

async function switchTo(page: Page, name: string) {
  await page.locator('.layout-switch').click();
  await dialogs(page).getByRole('button', { name, exact: true }).click();
  await dialogs(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.layout-switch-name')).toHaveText(name);
}

/** Add a bin of this size to the shelf in view, and leave its label. */
async function place(page: Page, code: string) {
  await addCard(page, code).click();
  await expect(inspector(page)).toContainText(`${code} bin`);
  await page.keyboard.press('Escape');
}

/** Type a number into a field of Setup → Bins and leave the field, which is when it counts. */
async function setNumber(field: Locator, value: string) {
  await field.fill(value);
  await field.press('Enter');
}

test.describe('ADD', () => {
  test('the checklist names each group with its number of sizes; unticking one hides its cards and nothing else, and is remembered', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, '30239');
    await place(page, 'XL');
    await place(page, 'TOTE');
    await expect(stageBins(page)).toHaveCount(3);

    // someone who never chose sees every built-in line; a size of their own is not ADD's to list
    await expect(addFilter(page)).toHaveText('ReadySpace, AkroBins, IKEA SAMLA, Sterilite');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
    await expect(addCards(page)).toHaveCount(43);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await addFilter(page).click();
    const boxes = checklist(page).getByRole('checkbox');
    // the checklist has one entry per line
    await expect(boxes).toHaveCount(4);
    await expect(checklist(page).locator('label')).toHaveText(['ReadySpace (7)', 'AkroBins (12)', 'IKEA SAMLA (8)', 'Sterilite (16)']);
    for (const box of await boxes.all()) await expect(box).toBeChecked();
    // the list stays open while boxes are ticked
    await checklist(page).getByRole('checkbox', { name: 'IKEA SAMLA (8)' }).uncheck();
    await checklist(page).getByRole('checkbox', { name: 'Sterilite (16)' }).uncheck();
    await expect(addCards(page)).toHaveCount(19);
    await checklist(page).getByRole('checkbox', { name: 'AkroBins (12)' }).uncheck();
    await expect(checklist(page)).toBeVisible();
    await expect(addGroup(page, 'AkroBins')).toHaveCount(0);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(addCards(page)).toHaveCount(7);
    await expect(addCard(page, '30239')).toHaveCount(0);
    // the AkroBin on the shelf is still there, and still an AkroBin
    await expect(stageBins(page)).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(checklist(page)).toHaveCount(0);
    await expect(addFilter(page)).toBeFocused();
    await expect(addFilter(page)).toHaveText('ReadySpace');
    await stageBins(page).filter({ hasText: '30239' }).click();
    await expect(inspector(page)).toContainText('30239 bin · AkroBins · 8.25×10.875×7 in');
    await page.keyboard.press('Escape');
    await expectSaved(page, (l) => expect(l.units[2].shelves[2].columns.map((c) => c.kind === 'stack' && c.bins[0].typeId)).toEqual(['akro-30239', 'rs-xl', TOTE.id]));

    // it is a preference of this browser, not of the layout: the same in another layout, and after a reload
    await expect(async () => {
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).add, VIEW_KEY)).toEqual({ readyspace: true, akrobins: false, samla: false, sterilite: false });
    }).toPass();
    await newLayout(page);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await switchTo(page, 'Demo storage room');
    await gotoShelf(page, SHELF.U3_T2);
    await expect(stageBins(page)).toHaveCount(3);
    await expect(stageBins(page).filter({ hasText: '30239' })).toHaveCount(1);

    // neither line ticked says so, briefly, with a way to tick one; the sizes of one's own are where they were
    await addFilter(page).click();
    await checklist(page).getByRole('checkbox', { name: 'ReadySpace (7)' }).uncheck();
    await page.keyboard.press('Escape');
    const add = page.getByRole('region', { name: 'Add bins' });
    await expect(addFilter(page)).toHaveText('Nothing ticked');
    await expect(add.locator('.custom-empty')).toHaveText('No built-in line is ticked. Show ReadySpace, AkroBins, IKEA SAMLA or Sterilite.');
    await expect(addCards(page)).toHaveCount(0);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await add.getByRole('button', { name: 'ReadySpace', exact: true }).click();
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(addFilter(page)).toHaveText('ReadySpace');
    // ticking a line in the list brings its cards back just the same
    await addFilter(page).click();
    await checklist(page).getByRole('checkbox', { name: 'ReadySpace (7)' }).uncheck();
    await checklist(page).getByRole('checkbox', { name: 'AkroBins (12)' }).check();
    await expect(addGroup(page, 'AkroBins').locator('.bin-card')).toHaveCount(12);
    // a click elsewhere closes the list
    await page.locator('.crumb-unit').click();
    await expect(checklist(page)).toHaveCount(0);
    await expect(addFilter(page)).toHaveText('AkroBins');
    await expect(planned(page, '30239')).toHaveText('1');
    await expect(stageBins(page)).toHaveCount(3);
  });
});

test.describe('Custom bins', () => {
  test('a size added in one layout is under CUSTOM in the other, and editing it changes it in both', async ({ page }) => {
    await openWith(page);
    await openSetup(page, 'Bins');
    await addBinButton(page).click();
    const row = binsSection(page, 'Custom bins').locator('tbody tr').first();
    await expect(row.getByLabel('Code')).toBeFocused();
    await page.keyboard.type('crate');
    await row.getByLabel('Name').fill('Parts crate');
    for (const [label, v] of [['Width', '12'], ['Depth', '12'], ['Height', '8']]) await setNumber(row.getByLabel(label), v);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await gotoShelf(page, SHELF.U3_T2);
    await addCard(page, 'CRATE').click();
    await expect(inspector(page)).toContainText('CRATE bin · Custom · 12×12×8 in');
    await page.keyboard.press('Escape');

    // another layout: the crate is there to add, without doing anything
    await newLayout(page);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['CRATE']);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'CRATE');
    await expect(stageBins(page)).toHaveCount(1);

    // re-measured and renamed here…
    await openSetup(page, 'Bins');
    await setNumber(row.getByLabel('Height'), '9');
    await row.getByLabel('Code').fill('box');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(addCard(page, 'BOX').locator('.bin-card-dims')).toHaveText('12×12×9');
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('BOX bin · Custom · 12×12×9 in');
    await page.keyboard.press('Escape');
    // …it is the same bin in the first layout
    await switchTo(page, 'Demo storage room');
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['BOX']);
    await gotoShelf(page, SHELF.U3_T2);
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('BOX bin · Custom · 12×12×9 in');

    // one list of sizes, kept beside the layouts; the layouts only say which size each stack is
    const bins = (await savedBins(page))!;
    expect(bins.mine.map((m) => [m.code, m.name, m.w, m.d, m.h])).toEqual([['BOX', 'Parts crate', 12, 12, 9]]);
    await expect(async () => {
      const { layouts } = await savedStore(page);
      expect(layouts).toHaveLength(2);
      for (const l of layouts) {
        expect('binTypes' in l).toBe(false);
        expect(l.units[2].shelves[2].columns.map((c) => c.kind === 'stack' && c.bins[0].typeId)).toEqual([bins.mine[0].id]);
      }
    }).toPass();
  });

  test('how many are owned, and a colour chosen for a built-in size, are the same in every layout', async ({ page }) => {
    await openWith(page); // 9 XL in the plan, 6 owned
    await expect(planned(page, 'XL')).toHaveText('9/6');
    await expect(page.locator('.rail .problems li.warning')).toHaveText(['XL: plan uses 9 but you own 6 (need 3 more).']);
    await newLayout(page);
    await expect(planned(page, 'XL')).toHaveText('0/6');
    await expect(planned(page, '30239')).toHaveText('0');

    await openSetup(page, 'Bins');
    const xl = binRow(page, 'ReadySpace', 'XL');
    await expect(xl.getByLabel('How many XL you own')).toHaveValue('6');
    await setNumber(xl.getByLabel('How many XL you own'), '12');
    await setNumber(binRow(page, 'AkroBins', '30239').getByLabel('How many 30239 you own'), '4');
    await xl.getByLabel('Colour').fill('#dc2626');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(planned(page, 'XL')).toHaveText('0/12');
    await expect(planned(page, '30239')).toHaveText('0/4');

    // the first layout counts its own plan against the same numbers
    await switchTo(page, 'Demo storage room');
    await expect(planned(page, 'XL')).toHaveText('9/12');
    await expect(planned(page, '30239')).toHaveText('0/4');
    await expect(page.locator('.rail .problems li.warning')).toHaveCount(0);
    expect(await savedBins(page)).toEqual({ mine: [], owned: { 'rs-xl': 12, 'rs-s': 20, 'akro-30239': 4 }, colors: { 'rs-xl': '#dc2626' } });
    await expect(addCard(page, 'XL').locator('.glyph [fill="#dc2626"]').first()).toBeAttached();

    // emptied, there is no number again
    await openSetup(page, 'Bins');
    await setNumber(binRow(page, 'ReadySpace', 'XL').getByLabel('How many XL you own'), '');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(planned(page, 'XL')).toHaveText('9');
    expect((await savedBins(page))!.owned).toEqual({ 'rs-s': 20, 'akro-30239': 4 });
  });

  test('a new size that stops bins from fitting is asked about first, and says in which layouts', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE'); // 12.5" under 16.5": fits
    await newLayout(page);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await expect(page.locator('.rail .problems li.error')).toHaveCount(0);

    await openSetup(page, 'Bins');
    const height = binRow(page, 'Custom bins', 'TOTE').getByLabel('Height');
    await setNumber(height, '18');
    await expect(dialogs(page)).toHaveCount(2);
    const ask = dialogs(page).last();
    await expect(ask).toHaveAccessibleName('Changing TOTE height creates 2 problems');
    await expect(ask).toContainText('This size is the same in every layout.');
    await expect(ask.locator('.problems-where')).toHaveText(['In “Demo storage room”:', 'In “Layout 2”:']);
    await expect(ask.locator('.problems li')).toHaveCount(2);
    // not applied: nothing changes anywhere
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    expect((await savedBins(page))!.mine[0].h).toBe(12.5);

    await setNumber(height, '18');
    await dialogs(page).last().getByRole('button', { name: 'Apply anyway' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    expect((await savedBins(page))!.mine[0].h).toBe(18);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    // each layout now has the problem, and no bin was moved or removed
    await expect(page.locator('.rail .problems li.error')).toHaveCount(1);
    await expect(stageBins(page)).toHaveCount(1);
    await switchTo(page, 'Demo storage room');
    await expect(page.locator('.rail .problems li.error')).toHaveCount(1);
    await gotoShelf(page, SHELF.U3_T2);
    await expect(stageBins(page)).toHaveCount(1);
  });

  test('deleting a size that is in use is refused and says where its bins are; an unused size goes, and can be brought back', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await newLayout(page);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await place(page, 'TOTE');
    await expect(stageBins(page)).toHaveCount(2);

    await openSetup(page, 'Bins');
    await dialogs(page).getByRole('button', { name: 'Delete TOTE' }).click();
    const says = dialogs(page).last();
    await expect(says).toHaveAccessibleName('TOTE is in use');
    await expect(says).toContainText('3 bins of this size are in your layouts:');
    await expect(says.locator('.usage li')).toHaveText(['“Demo storage room”: 1 bin', '“Layout 2”: 2 bins']);
    await expect(says).toContainText('Nothing was deleted. Delete or replace those bins first (search for TOTE to find them), then delete the size.');
    // there is nothing to confirm: one button, and the size stays
    await expect(says.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await says.getByRole('button', { name: 'OK' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(binRow(page, 'Custom bins', 'TOTE')).toHaveCount(1);
    expect((await savedBins(page))!.mine).toEqual([TOTE]);

    // a size nothing uses is deleted at once, with a way back
    await addBinButton(page).click();
    await expect(binRow(page, 'Custom bins', 'NEW')).toHaveCount(1);
    await dialogs(page).getByRole('button', { name: 'Delete NEW' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(binRow(page, 'Custom bins', 'NEW')).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('Deleted NEW from Custom bins.');
    expect((await savedBins(page))!.mine).toEqual([TOTE]);
    await toastButton(page, 'Undo').click();
    await expect(binRow(page, 'Custom bins', 'NEW')).toHaveCount(1);
    expect((await savedBins(page))!.mine.map((m) => m.code)).toEqual(['TOTE', 'NEW']);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(stageBins(page)).toHaveCount(2);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'NEW']);
  });

  test('a code is used once among Custom bins; a built-in size’s code is allowed and said; a built-in size can be copied to correct it', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await openSetup(page, 'Bins');
    await addBinButton(page).click();
    const rows = binsSection(page, 'Custom bins').locator('tbody tr');
    const code = rows.nth(1).getByLabel('Code');
    await expect(code).toHaveValue('NEW');
    // the tote's code again: said under the field, and not saved
    await code.fill('tote');
    await expect(rows.nth(1).locator('.field-err')).toHaveText('Another of your bins is called TOTE');
    expect((await savedBins(page))!.mine.map((m) => m.code)).toEqual(['TOTE', 'NEW']);
    await code.blur();
    await expect(code).toHaveValue('NEW');
    // the code of a built-in size is fine, and the row says there are two now
    await code.fill('xl');
    await expect(rows.nth(1).locator('.field-err')).toHaveCount(0);
    await expect(rows.nth(1).locator('.field-note')).toHaveText('ReadySpace also uses the code XL. Yours is listed under Custom.');

    // built-in sizes have nothing to type a size into; a copy under Custom bins does
    await expect(binsSection(page, 'AkroBins').getByRole('textbox', { name: 'Code' })).toHaveCount(0);
    await expect(binRow(page, 'AkroBins', '30239').locator('.fixed-size')).toHaveText(['8.25″', '10.875″', '7″', '0″']);
    await dialogs(page).getByRole('button', { name: 'Copy 30239 to Custom bins' }).click();
    await expect(toastText(page).last()).toHaveText('Copied 30239 to Custom bins. Correct its sizes there.');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2).getByLabel('Code')).toBeFocused();
    await expect(rows.nth(2).getByLabel('Code')).toHaveValue('30239');
    await expect(rows.nth(2).getByLabel('Width')).toHaveValue('8.25');
    await expect(rows.nth(2).locator('.field-note')).toHaveText('AkroBins also uses the code 30239. Yours is listed under Custom.');
    await setNumber(rows.nth(2).getByLabel('Width'), '8 1/8');
    // one of the Custom bins is called XL already, so a copy of the built-in XL gets a code of its own
    await dialogs(page).getByRole('button', { name: 'Copy XL to Custom bins' }).click();
    await expect(toastText(page).last()).toHaveText('Copied XL to Custom bins as XL-2. Correct its sizes there.');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    expect((await savedBins(page))!.mine.map((m) => [m.code, m.w, m.d, m.h])).toEqual([['TOTE', 15, 21.25, 12.5], ['XL', 10, 10, 5], ['30239', 8.125, 10.875, 7], ['XL-2', 16.5, 14.75, 7]]);

    // Add and the inspector say which XL, and which 30239, is which
    await expect(page.getByRole('button', { name: /^Add XL bin \(ReadySpace\), 16\.5 by 14\.75 by 7 inches/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add 30239 bin \(AkroBins\), 8\.25 by/ })).toBeVisible();
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'XL', '30239', 'XL-2']);
    await gotoShelf(page, SHELF.U3_T2);
    await page.getByRole('button', { name: /^Add 30239 bin \(Custom bins\), 8\.125 by/ }).click();
    await expect(inspector(page)).toContainText('30239 bin · Custom · 8.125×10.875×7 in');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Add XL bin \(Custom bins\)/ }).click();
    await expect(inspector(page)).toContainText('XL bin · Custom · 10×10×5 in');
  });
});

/** A bin size as layouts carried it before sizes were built in. */
const OLD_TOTE = { id: 'bt-tote', code: 'TOTE', name: 'Grey tote', w: 15, d: 21.25, h: 12.5, overlap: 0, owned: 3, color: '#475569' };
const OLD_CRATE = { id: 'bt-crate', code: 'CRATE', name: 'Parts crate', w: 12, d: 12, h: 8, overlap: 0.5, owned: null, color: '#0d9488' };
const READYSPACE_IDS: Record<string, string> = { 'bt-xl': 'rs-xl', 'bt-l': 'rs-l', 'bt-mw': 'rs-mw', 'bt-mt': 'rs-mt', 'bt-m': 'rs-m', 'bt-s': 'rs-s', 'bt-xs': 'rs-xs' };

type OldLayout = Omit<typeof demoV2, 'binTypes'> & { binTypes: Array<(typeof demoV2)['binTypes'][number]> };

/**
 * The demo room as version 2 saved it: its own seven sizes under the ids bt-xl … bt-xs, with
 * the numbers they had then (L 8 × 14, MT 11 × 7 × 8, S and XS 4 wide), and a tote of its
 * owner's on Unit 3 › Tier 2.
 */
function oldRoom(): OldLayout {
  const l = structuredClone(demoV2) as OldLayout;
  l.binTypes.push(OLD_TOTE);
  l.units[2].shelves[2].columns.push({ id: 'c-tote', kind: 'stack', x: 0, typeId: 'bt-tote', bins: [{ id: 'b-tote', ref: 'B-049', label: 'Camping', contents: '', notes: '', color: null }] });
  l.lastRef = { bin: 49, item: 6 };
  return l;
}

/** A second layout of the same age: the same sizes (8 XL owned here, and one tote), a crate nothing uses, bins on Unit 1 › Tier 3 only. */
function oldGarage(): OldLayout {
  const l = structuredClone(demoV2) as OldLayout;
  l.id = 'l-garage';
  l.name = 'Garage';
  l.binTypes = [...l.binTypes.map((t) => (t.id === 'bt-xl' ? { ...t, owned: 8 } : t)), { ...OLD_TOTE, owned: 1 }, OLD_CRATE];
  for (const u of l.units) for (const s of u.shelves) if (!(u.id === 'u-1' && s.code === 'T3')) s.columns = [];
  l.holding = [];
  return l;
}

/** Open the app on exactly this saved data: what a browser holds that last ran an older version. */
async function openOn(page: Page, store: object) {
  await page.goto('/');
  await page.evaluate(
    ([storeKey, backupKey, s, b]) => {
      localStorage.clear();
      localStorage.setItem(storeKey, JSON.stringify(s));
      localStorage.setItem(backupKey, JSON.stringify(b));
    },
    [STORE_KEY, BACKUP_KEY, store, backedUp(0)] as const,
  );
  await page.reload();
  await expect(page.locator('.app')).toBeVisible();
}

test.describe('data from before bin sizes were built in', () => {
  test('layouts saved with their own sizes: ReadySpace ones become the built-in sizes, the rest go to Custom bins, nothing moves, and one message says so', async ({ page }) => {
    const [room, garage] = [oldRoom(), oldGarage()];
    await openOn(page, { activeId: room.id, layouts: [room, garage] });
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');

    // the message: what changed, what went where, and that things may no longer fit
    await expect(banner(page)).toContainText('Bin sizes are now built in, and the same in every layout.');
    await expect(banner(page)).toContainText('Your ReadySpace bins now have the maker’s sizes (L, MT, S, XS changed).');
    await expect(banner(page)).toContainText('Your other sizes (TOTE, CRATE) are under Custom.');
    await expect(banner(page)).toContainText(/Nothing was moved or deleted, but \d+ things no longer fit \(\d+ in “Demo storage room”, \d+ in “Garage”\): see Problems\./);

    // one registry for both layouts: a size they both had is there once, with the larger number owned
    const bins = (await savedBins(page))!;
    expect(bins.mine.map((m) => [m.id, m.code, m.name, m.w, m.d, m.h, m.overlap])).toEqual([
      ['bt-tote', 'TOTE', 'Grey tote', 15, 21.25, 12.5, 0],
      ['bt-crate', 'CRATE', 'Parts crate', 12, 12, 8, 0.5],
    ]);
    expect(bins.owned).toEqual({ 'rs-xl': 8, 'rs-s': 20, 'bt-tote': 3 });
    expect(bins.colors).toEqual({});

    // the layouts were saved again without sizes; every bin kept its place, its order and its ID
    const store = await savedStore(page);
    expect(store.layouts.map((l) => [l.name, l.version, 'binTypes' in l])).toEqual([['Demo storage room', 4, false], ['Garage', 4, false]]);
    for (const [now, was] of [[store.layouts[0], room], [store.layouts[1], garage]] as const) {
      expect(stacks(now)).toEqual(stacks(was as unknown as Layout).map(([type, ...rest]) => [READYSPACE_IDS[type as string] ?? type, ...rest]));
      expect(now.lastRef).toEqual(was.lastRef);
    }

    // the bins are the built-in sizes now
    await expect(addGroup(page, 'ReadySpace').locator('.bin-card-dims')).toHaveText(['16.5×14.75×7', '8.25×14.75×7', '11×11×5', '8.25×11×7', '5.5×11×5', '4.125×7.375×3', '4.125×5.375×3']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'CRATE']);
    await expect(planned(page, 'XL')).toHaveText('9/8');
    await expect(planned(page, 'TOTE')).toHaveText('1/3');
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    await expect(inspector(page)).toContainText('MT bin · ReadySpace · 8.25×11×7 in');
    await expect(inspector(page).locator('.bin-id')).toHaveText('B-010');
    await page.keyboard.press('Escape');
    await gotoShelf(page, SHELF.U3_T2);
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('TOTE bin · Custom · 15×21.25×12.5 in');
    await expect(inspector(page).locator('.bin-id')).toHaveText('B-049');
    await page.keyboard.press('Escape');

    // what no longer fits is under Problems, and the message goes there
    const problems = page.locator('.rail').getByRole('region', { name: 'Problems' });
    const count = await problems.locator('li.error').count();
    expect(count).toBeGreaterThan(0);
    await expect(banner(page)).toContainText(`${count} in “Demo storage room”`);
    await banner(page).getByRole('button', { name: 'Show problems' }).click();
    await expect(problems).toHaveClass(/flash/);

    // what was saved before is kept, and comes as a backup file of exactly those layouts
    const before = await downloadFrom(page, () => banner(page).getByRole('button', { name: 'Download data from before' }).click());
    expect(before.name).toMatch(/^shelfvis-before-update-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(before.text) as { schema: string; version: number; activeId: string; layouts: unknown[] };
    expect([file.schema, file.version, file.activeId]).toEqual(['shelfvis-backup', 1, room.id]);
    expect(file.layouts).toEqual([room, garage]);

    // it is said once: it stays until "Got it", and does not come back
    await page.reload();
    await expect(banner(page)).toBeVisible();
    await banner(page).getByRole('button', { name: 'Got it' }).click();
    await expect(banner(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(banner(page)).toHaveCount(0);
    expect(await savedBins(page)).toEqual(bins);
    expect(await savedStore(page)).toEqual(store);
  });

  test('a full backup from then: "Add to what I have" brings its sizes into Custom bins without doubling one that is here, and keeps the larger number owned', async ({ page }) => {
    const here: BinRegistry = { ...DEMO_BINS_TOTE, owned: { ...DEMO_BINS.owned, [TOTE.id]: 5 } };
    await openWith(page, DEMO, undefined, here);
    const old = { ...oldRoom(), id: 'l-old', name: 'Old room' };
    old.binTypes = [...old.binTypes.map((t) => (t.id === 'bt-xl' ? { ...t, owned: 10 } : t.id === 'bt-tote' ? { ...t, owned: 2 } : t)), OLD_CRATE];
    const file = JSON.stringify({
      schema: 'shelfvis-backup', version: 1, exportedAt: '2026-10-01T10:00:00.000Z', activeId: old.id, layouts: [old], customLibrary: [],
      preferences: { theme: 'dark', view: { shelfId: null, depth: false } },
    });
    await openBackupTab(page);
    await chooseFile(importInput(page), 'shelfvis-backup-2026-10-01.json', file);

    const box = pane(page).locator('.import-backup');
    await expect(box.locator('.backup-layouts li')).toHaveCount(1);
    await expect(box.locator('.backup-extras').first()).toHaveText('Custom bins: 2 (1 not here yet) · Saved custom items: 0 · Preferences (theme and view): included');
    await expect(box.locator('.backup-extras').nth(1)).toHaveText(
      'This file is from before bin sizes were built in. Its ReadySpace bins get the built-in sizes (L, MT, S, XS change), so some shelves may show less free space or new problems. Nothing is moved or deleted.',
    );
    await expect(box).toContainText('Where the file and this browser both say how many of a size you own, the larger number is kept.');
    expect(await savedBins(page)).toEqual(here);

    await box.getByRole('button', { name: 'Add to what I have' }).click();
    await expect(toastText(page).last()).toHaveText('Added 1 layout and 1 bin size. Now showing "Old room".');
    await expect(page.locator('.layout-switch-name')).toHaveText('Old room');
    const bins = (await savedBins(page))!;
    // the tote that was here is the file's tote too; the crate is new
    expect(bins.mine.map((m) => [m.id, m.code])).toEqual([[TOTE.id, 'TOTE'], ['bt-crate', 'CRATE']]);
    expect(bins.owned).toEqual({ 'rs-xl': 10, 'rs-s': 20, [TOTE.id]: 5 });
    await expect(async () => {
      const { layouts } = await savedStore(page);
      expect(layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Old room']);
      expect(layouts[0]).toEqual(DEMO);
      expect(stacks(layouts[1])).toEqual(stacks(old as unknown as Layout).map(([type, ...rest]) => [type === 'bt-tote' ? TOTE.id : (READYSPACE_IDS[type as string] ?? type), ...rest]));
    }).toPass();
    // preferences are left alone, and so is the choice of what Add shows
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
    await expect(planned(page, 'XL')).toHaveText('9/10');
  });

  test('a single-layout file from then imports the same way, and a second time adds no size twice', async ({ page }) => {
    await openWith(page);
    const file = JSON.stringify({ ...oldRoom(), id: 'l-old', name: 'Old room' });
    await openBackupTab(page);
    await chooseFile(importInput(page), 'old-room.shelfvis.json', file);
    const ready = pane(page).locator('.import-ok');
    await expect(ready).toContainText('Ready to import Old room: 4 units');
    await expect(ready.locator('.import-library')).toHaveText('One of its bin sizes is not here yet (TOTE): it will be added to Custom bins.');
    await expect(ready.locator('.backup-extras')).toContainText('Its ReadySpace bins get the built-in sizes (L, MT, S, XS change)');
    await ready.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Old room" as a new layout. 1 bin size added to Custom bins.');
    await expect(page.locator('.layout-switch-name')).toHaveText('Old room');
    const bins = (await savedBins(page))!;
    expect(bins.mine.map((m) => [m.id, m.code, m.w, m.d, m.h])).toEqual([['bt-tote', 'TOTE', 15, 21.25, 12.5]]);
    // 6 XL were owned here and in the file; the tote's 3 come with it
    expect(bins.owned).toEqual({ 'rs-xl': 6, 'rs-s': 20, 'bt-tote': 3 });
    await expectSaved(page, (l) => {
      expect(l.version).toBe(4);
      expect('binTypes' in l).toBe(false);
      expect(stacks(l)).toEqual(stacks(oldRoom() as unknown as Layout).map(([type, ...rest]) => [READYSPACE_IDS[type as string] ?? type, ...rest]));
    });
    await gotoShelf(page, SHELF.U3_T2);
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('TOTE bin · Custom');
    await page.keyboard.press('Escape');

    // the same file once more: its tote is here now
    await openBackupTab(page);
    await chooseFile(importInput(page), 'old-room.shelfvis.json', file);
    await expect(ready).toContainText('Ready to import Old room');
    await expect(ready.locator('.import-library')).toHaveCount(0);
    await ready.getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Old room" as a new layout.');
    expect(await savedBins(page)).toEqual(bins);
    await expect(async () => expect((await savedStore(page)).layouts).toHaveLength(3)).toPass();
  });
});

test.describe('files', () => {
  test('a full backup carries Custom bins, what is owned, colours and what Add shows; restored in an empty browser, all of it is back', async ({ page }) => {
    const here: BinRegistry = { mine: [TOTE], owned: { ...DEMO_BINS.owned, [TOTE.id]: 2 }, colors: { 'rs-xl': '#dc2626' } };
    await openWith(page, DEMO, undefined, here);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await place(page, '30270');
    await showGroup(page, /^AkroBins/, false);
    await expectSaved(page, (l) => expect(l.units[2].shelves[2].columns).toHaveLength(2));

    await openBackupTab(page);
    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    const backup = JSON.parse(file.text) as BackupFile;
    expect([backup.schema, backup.version]).toEqual(['shelfvis-backup', 3]);
    expect(backup.bins).toEqual(here);
    expect(backup.preferences.add).toEqual({ readyspace: true, akrobins: false, samla: true, sterilite: true });
    expect(backup.layouts.map((l) => 'binTypes' in l)).toEqual([false]);
    const before = await savedStore(page);

    // another browser, or this one after its data was cleared
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(setup(page)).toBeVisible();
    await chooseFile(setup(page).locator('input[type=file]'), file.name, file.text);
    await expect(setup(page).locator('.backup-extras')).toHaveText('Custom bins: 1 · Saved custom items: 0 · Preferences (theme and view): included');
    await setup(page).getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    expect(await savedBins(page)).toEqual(here);
    await expect(async () => expect(await savedStore(page)).toEqual(before)).toPass();
    // Add is as it was left: AkroBins unticked. The tote is under Custom, 2 of them owned
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'IKEA SAMLA', 'Sterilite']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(planned(page, 'TOTE')).toHaveText('1/2');
    await expect(addCard(page, 'XL').locator('.glyph [fill="#dc2626"]').first()).toBeAttached();
    // and the AkroBin that was placed is on its shelf, though its group is not shown
    await gotoShelf(page, SHELF.U3_T2);
    await expect(stageBins(page)).toHaveCount(2);
    await stageBins(page).filter({ hasText: '30270' }).click();
    await expect(inspector(page)).toContainText('30270 bin · AkroBins · 16.5×18×11 in');
    // no message about old sizes: there were none
    await expect(banner(page)).toHaveCount(0);
  });

  test('"Replace everything" replaces the bins too; a single-layout file carries the sizes it uses and brings them along', async ({ page }) => {
    const here: BinRegistry = { mine: [TOTE], owned: { [TOTE.id]: 2 }, colors: {} };
    await openWith(page, DEMO, undefined, here);
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await expectSaved(page, (l) => expect(l.units[2].shelves[2].columns).toHaveLength(1));

    // this layout as a file: its sizes are in it, with the numbers they have and how many are owned
    await openBackupTab(page);
    const single = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download this layout (.json)' }).click());
    const saved = JSON.parse(single.text) as { version: number; binTypes: Array<{ id: string; code: string; w: number; owned: number | null }> };
    expect(saved.version).toBe(4);
    expect(saved.binTypes.map((t) => t.code)).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS', 'TOTE']);
    expect(saved.binTypes.find((t) => t.code === 'TOTE')).toMatchObject({ id: TOTE.id, w: 15, owned: 2 });
    expect(saved.binTypes.find((t) => t.code === 'L')).toMatchObject({ id: 'rs-l', w: 8.25, owned: null });
    const full = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    await page.keyboard.press('Escape');

    // a browser with other bins of its own
    const other: BinRegistry = { mine: [{ ...TOTE, id: 'mb-crate', code: 'CRATE', name: 'Parts crate', w: 12, d: 12, h: 8 }], owned: { 'rs-xl': 40, 'mb-crate': 7 }, colors: {} };
    await openWith(page, { ...DEMO, id: 'l-other', name: 'Other room' }, undefined, other);
    // the single layout joins what is here: its tote is added, and the larger number owned is kept
    await openBackupTab(page);
    await chooseFile(importInput(page), single.name, single.text);
    await expect(pane(page).locator('.import-ok .import-library')).toHaveText('One of its bin sizes is not here yet (TOTE): it will be added to Custom bins.');
    await expect(pane(page).locator('.import-ok .backup-extras')).toHaveCount(0);
    await pane(page).getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Demo storage room" as a new layout. 1 bin size added to Custom bins.');
    expect(await savedBins(page)).toEqual({ mine: [...other.mine, TOTE], owned: { 'rs-xl': 40, 'mb-crate': 7, [TOTE.id]: 2 }, colors: {} });
    await gotoShelf(page, SHELF.U3_T2);
    await expect(stageBins(page)).toHaveCount(1);

    // the full backup replaces everything, the bins included (what was here is downloaded first)
    await openBackupTab(page);
    await chooseFile(importInput(page), full.name, full.text);
    const kept = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Replace everything' }).click());
    expect((JSON.parse(kept.text) as BackupFile).bins.mine.map((m) => m.code)).toEqual(['CRATE', 'TOTE']);
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(async () => expect(await savedBins(page)).toEqual(here)).toPass();
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(planned(page, 'XL')).toHaveText('9');
  });
});

/** The first shelf of Unit 3 on the room map: its open top, 24" of height to stack in. */
const U3_TOP = 8;
const CRATE = { code: 'CRATE', name: 'Milk crate', w: 13, d: 13.25, h: 11, overlap: 0 };
const MONITOR = { id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#0d9488' };
const newMenu = (page: Page) => page.getByRole('menu', { name: 'New' });
const binForm = (page: Page) => page.getByRole('dialog', { name: 'Add a bin size' });

test.describe('CUSTOM: bin sizes of one’s own beside the saved items', () => {
  test('"New" offers a bin size or an item, and says what each is; "Item" is the form it always was', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U3_T2);
    const open = customPanel(page).getByRole('button', { name: 'New', exact: true });
    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(newMenu(page).getByRole('menuitem')).toHaveText([
      'Bin sizeA bin you have several of. Stacks on bins of the same size, is counted, and is in every layout.',
      'ItemA one-off thing: a boxed monitor, a backpack. Nothing is stacked on it.',
    ]);
    // all of it on the page, though the rail around it clips what hangs out of it
    await expect(newMenu(page)).toBeInViewport({ ratio: 1 });
    // the keyboard works it: the first choice has the focus, the arrows move, Esc closes it and gives the focus back
    await expect(newMenu(page).getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(newMenu(page).getByRole('menuitem').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(newMenu(page)).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(dialogs(page)).toHaveCount(0);

    // Item: the form for a custom item, as before
    await customNew(page, 'Item');
    const form = dialogs(page);
    await expect(form).toHaveAccessibleName('Add a custom item');
    await form.getByLabel('Label').fill('Toolbox');
    for (const [i, v] of ['20', '9', '9'].entries()) await form.locator('.dims input').nth(i).fill(v);
    await expect(form.getByRole('checkbox', { name: /Save to Custom/ })).toBeChecked();
    await form.getByRole('button', { name: 'Add to Unit 3 › Tier 2' }).click();
    await expect(toastText(page).last()).toHaveText('Added "Toolbox" and saved it to Custom.');
    await expect(inspector(page).locator('.title-input')).toHaveValue('Toolbox');
    await expect(customPanel(page).locator('.custom-name')).toHaveText(['Toolbox']);
    await expect(customPanel(page).getByRole('button', { name: 'Place Toolbox: 20 by 9 by 9 inches' })).toBeVisible();
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LIBRARY_KEY)).toMatchObject([{ label: 'Toolbox', w: 20, d: 9, h: 9 }]);
    // an item is not a bin size
    expect((await savedBins(page))!.mine).toEqual([]);
    await expect(customBins(page)).toHaveCount(0);
  });

  test('"New → Bin size" adds a size without leaving the shelf; in another layout it is under CUSTOM, and bins of it stack and are counted', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, U3_TOP);
    await addBinSize(page, 'crate', [13, '13 1/4', 11], 'Milk crate');
    await expect(toastText(page).last()).toHaveText('Added CRATE to Custom. Click or drag it to place a bin; it is there in every layout.');
    // still on the shelf, nothing placed, and the size is in the registry with a colour of its own
    await expectShelf(page, 'Unit 3', 'TOP');
    await expect(stageBins(page)).toHaveCount(0);
    const [crate] = (await savedBins(page))!.mine;
    expect(crate).toMatchObject(CRATE);
    expect(crate.color).toMatch(/^#[0-9a-f]{6}$/);
    // under CUSTOM, not ADD
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['CRATE']);
    await expect(customBins(page).locator('.bin-card-dims')).toHaveText(['13×13.25×11']);
    await expect(addCards(page)).toHaveCount(43);
    await expect(addCard(page, 'CRATE')).toHaveAccessibleName('Add CRATE bin (Custom bins), 13 by 13.25 by 11 inches. 0 in the plan (0 on shelves, 0 in holding)');
    await expect(addCard(page, 'CRATE')).toHaveAttribute('title', /^Milk crate · Custom bins\n/);

    // another layout: it is there without doing anything
    await newLayout(page);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['CRATE']);
    await gotoShelf(page, U3_TOP);
    await place(page, 'CRATE');
    // a second one goes on the first: bins of a size stack
    await place(page, 'CRATE');
    await expect(stageBins(page)).toHaveCount(2);
    await expectSaved(page, (l) => {
      const cols = l.units[2].shelves[0].columns;
      expect(cols.map((c) => (c.kind === 'stack' ? [c.bins[0].typeId, c.bins.length] : null))).toEqual([[crate.id, 2]]);
    });
    // and are counted, out of how many are owned once that is said
    await expect(planned(page, 'CRATE')).toHaveText('2');
    await expect(addCard(page, 'CRATE')).toHaveAccessibleName(/2 in the plan \(2 on shelves, 0 in holding\)$/);
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('CRATE bin · Custom · 13×13.25×11 in');
    await page.keyboard.press('Escape');
    await customPanel(page).getByRole('button', { name: 'Edit bin size CRATE' }).click();
    await setNumber(binRow(page, 'Custom bins', 'CRATE').getByLabel('How many CRATE you own'), '1');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(planned(page, 'CRATE')).toHaveText('2/1');
    await expect(customBins(page).locator('.custom-bin')).toHaveClass(/over/);
    // the count is each layout's own
    await switchTo(page, 'Demo storage room');
    await expect(planned(page, 'CRATE')).toHaveText('0/1');
  });

  test('the quick form checks what Setup → Bins checks: a code of its own, three sizes, and a size that is here already is not added again', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await customNew(page, 'Bin size');
    const form = binForm(page);
    const add = form.getByRole('button', { name: 'Add to Custom' });
    await expect(form.getByLabel('Code')).toBeFocused();
    // nothing typed: what is missing is marked, nothing is added
    await add.click();
    await expect(form.locator('.field-err')).toHaveText(['Give it a code', 'Needed', 'Needed', 'Needed']);
    // a code another of one's own sizes has
    await form.getByLabel('Code').fill('to te');
    await expect(form.getByLabel('Code')).toHaveValue('TOTE');
    await expect(form.locator('.bin-quick-err')).toHaveText('Another of your bins is called TOTE');
    // a size that cannot be read
    await form.getByLabel('Width').fill('wide');
    await form.getByLabel('Depth').click();
    await expect(form.locator('.field.has-err').filter({ hasText: 'Width' }).locator('.field-err')).toHaveText('e.g. 14.75 or 14 3/4');
    await expect(add).toBeDisabled();
    // the tote exactly: it is that one
    for (const [label, v] of [['Width', '15'], ['Depth', '21 1/4'], ['Height', '12.5']]) await form.getByLabel(label).fill(v);
    await form.getByLabel('Name (optional)').click();
    await expect(form.getByLabel('Depth')).toHaveValue('21.25');
    await expect(form.getByRole('status')).toHaveText('You have this size already, under Custom. It is not added again.');
    await expect(form.locator('.field-err')).toHaveCount(0);
    await expect(add).toBeDisabled();
    // the same code on another size is still refused, with the size that has it
    await form.getByLabel('Height').fill('9');
    await form.getByLabel('Name (optional)').click();
    await expect(form.locator('.bin-quick-err')).toHaveText('You already have a TOTE (15 × 21.25 × 12.5″). Give this one another code.');
    await add.click();
    await expect(form).toBeVisible();
    // a built-in size, typed in by someone who did not see that it is built in
    await form.getByLabel('Code').fill('xl');
    for (const [label, v] of [['Width', '16.5'], ['Depth', '14 3/4'], ['Height', '7']]) await form.getByLabel(label).fill(v);
    await form.getByLabel('Name (optional)').click();
    await expect(form.getByRole('status')).toHaveText('This is the built-in ReadySpace XL. It is under Add already, so it is not added again.');
    await expect(add).toBeDisabled();
    expect((await savedBins(page))!.mine).toEqual([TOTE]);
    // a size of one's own may have a built-in code, and is told so
    await form.getByLabel('Height').fill('10');
    await form.getByLabel('Name (optional)').click();
    await expect(form.getByRole('status')).toHaveText('ReadySpace also uses the code XL. Yours is listed under Custom.');
    await add.click();
    await expect(form).toHaveCount(0);
    expect((await savedBins(page))!.mine.map((m) => [m.code, m.name, m.w, m.d, m.h, m.overlap])).toEqual([['TOTE', 'Grey tote', 15, 21.25, 12.5, 0], ['XL', 'XL', 16.5, 14.75, 10, 0]]);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'XL']);
    // Cancel adds nothing
    await customNew(page, 'Bin size');
    await binForm(page).getByLabel('Code').fill('gone');
    await binForm(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    expect((await savedBins(page))!.mine).toHaveLength(2);
  });

  test('a bin size comes first and behaves as under ADD: a click, a drag to the shelf, to a shelf on the room map and to holding', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await page.evaluate(([key, lib]) => localStorage.setItem(key, JSON.stringify(lib)), [LIBRARY_KEY, [MONITOR]] as const);
    await page.reload();
    // one section, one list: the bin sizes, then the saved items, told apart by a small heading each
    await expect(customPanel(page).locator('.rail-title')).toContainText('Custom');
    await expect(customPanel(page).locator('.custom-sub')).toHaveText(['Bins stack · counted', 'Items one of a kind']);
    const cards = customPanel(page).locator('.custom-row .custom-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toHaveAccessibleName(/^Add TOTE bin \(Custom bins\)/);
    await expect(cards.nth(1)).toHaveAccessibleName(/^Place Dell 27in monitor:/);
    await gotoShelf(page, SHELF.U3_T2);

    // a click: on the shelf in view, its label ready to type in
    await addCard(page, 'TOTE').click();
    await expect(stageBins(page)).toHaveCount(1);
    await expect(inspector(page)).toContainText('TOTE bin · Custom · 15×21.25×12.5 in');
    await page.keyboard.press('Escape');

    // onto a shelf on the room map: the view stays, and a message offers to go there
    await dragTo(page, await centre(addCard(page, 'TOTE')), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U4_T1)));
    await page.mouse.up();
    await expect(toastText(page).last()).toHaveText('Added to Unit 4 › Tier 1');
    await expectShelf(page, 'Unit 3', 'T2');
    await expectSaved(page, (l) => expect(l.units[3].shelves[3].columns.map((c) => c.kind === 'stack' && c.bins[0].typeId)).toEqual([TOTE.id]));

    // onto the shelf in view, where it is dropped
    const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
    await dragTo(page, await centre(addCard(page, 'TOTE')), { x: front.x + front.width * 0.7, y: front.y + front.height - 30 });
    await expect(page.locator('.drag-ghost')).toContainText('TOTE');
    await page.mouse.up();
    await expect(stageBins(page)).toHaveCount(2);

    // into holding
    const held = page.locator('.hold-card');
    const before = await held.count();
    await dragTo(page, await centre(addCard(page, 'TOTE')), await centre(page.locator('[data-hold-zone]')));
    await page.mouse.up();
    await expect(held).toHaveCount(before + 1);
    // all four are counted: three on shelves, one in holding
    await expect(addCard(page, 'TOTE')).toHaveAccessibleName(/4 in the plan \(3 on shelves, 1 in holding\)$/);
    await expect(planned(page, 'TOTE')).toHaveText('4');
    // with only one kind there is nothing to tell apart, and no headings
    await customPanel(page).getByRole('button', { name: 'Delete saved item Dell 27in monitor' }).click();
    await expect(customPanel(page).locator('.custom-sub')).toHaveCount(0);
  });

  test('the pencil on a bin size opens it in Setup → Bins, where a new size is asked about; its × refuses while bins of it are placed', async ({ page }) => {
    await openWith(page, DEMO, undefined, { ...DEMO_BINS, mine: [TOTE, { ...TOTE, id: 'mb-spare', code: 'SPARE', name: 'Spare' }] });
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await customPanel(page).getByRole('button', { name: 'Edit bin size TOTE' }).click();
    await expect(dialogs(page)).toHaveAccessibleName('Bins');
    const row = binRow(page, 'Custom bins', 'TOTE');
    await expect(row.getByLabel('Code')).toBeFocused();
    // the second size opens on its own row
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await customPanel(page).getByRole('button', { name: 'Edit bin size SPARE' }).click();
    await expect(binRow(page, 'Custom bins', 'SPARE').getByLabel('Code')).toBeFocused();
    // too tall for where one stands: asked about, as from the Setup menu
    await setNumber(row.getByLabel('Height'), '18');
    const ask = dialogs(page).last();
    await expect(ask).toHaveAccessibleName('Changing TOTE height creates 1 problem');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect((await savedBins(page))!.mine[0].h).toBe(12.5);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();

    // deleting from the card: refused while a bin of the size is placed
    await customPanel(page).getByRole('button', { name: 'Delete bin size TOTE' }).click();
    await expect(dialogs(page)).toHaveAccessibleName('TOTE is in use');
    await expect(dialogs(page).locator('.usage li')).toHaveText(['“Demo storage room”: 1 bin']);
    await dialogs(page).getByRole('button', { name: 'OK' }).click();
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'SPARE']);
    // a size nothing uses goes at once, with a way back
    await customPanel(page).getByRole('button', { name: 'Delete bin size SPARE' }).click();
    await expect(toastText(page).last()).toHaveText('Deleted SPARE from Custom bins.');
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await toastButton(page, 'Undo').click();
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'SPARE']);
  });

  test('a view preference saved while ADD also listed one’s own sizes, with them unticked, hides nothing', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ shelfId: null, depth: false, add: { readyspace: true, akrobins: false, mine: false } })), VIEW_KEY);
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    // the tote is under CUSTOM and can be placed; what was said about the built-in lines still holds
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(addFilter(page)).toHaveText('ReadySpace');
    await addFilter(page).click();
    await expect(checklist(page).getByRole('checkbox')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await gotoShelf(page, SHELF.U3_T2);
    await place(page, 'TOTE');
    await expect(stageBins(page)).toHaveCount(1);
    // what is saved from now on has no such flag
    await expect(async () => {
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).add, VIEW_KEY)).toEqual({ readyspace: true, akrobins: false, samla: false, sterilite: false });
    }).toPass();
  });

  test('a backup whose preferences still have a `mine` flag imports: on a first visit, and over what is here', async ({ page }) => {
    const here: BinRegistry = { mine: [TOTE], owned: { [TOTE.id]: 2 }, colors: {} };
    const made = buildBackup({ activeId: DEMO.id, layouts: [DEMO] }, here, [MONITOR], { theme: 'light', view: { shelfId: null, depth: false }, add: ALL_GROUPS }, new Date('2026-11-28T10:00:00Z'));
    const old = JSON.stringify({ ...made, preferences: { ...made.preferences, add: { readyspace: false, akrobins: true, mine: false } } });
    expect(JSON.parse(old).version).toBe(3);

    // a first visit: restored whole
    await page.goto('/');
    await expect(setup(page)).toBeVisible();
    await chooseFile(setup(page).locator('input[type=file]'), 'shelfvis-backup-2026-11-28.json', old);
    await expect(setup(page).locator('.backup-extras')).toHaveText('Custom bins: 1 · Saved custom items: 1 · Preferences (theme and view): included');
    await setup(page).getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    expect(await savedBins(page)).toEqual(here);
    await expect(page.locator('.add-group-name')).toHaveText(['AkroBins']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(planned(page, 'TOTE')).toHaveText('0/2');
    await expect(customPanel(page).locator('.custom-name')).toHaveText(['Dell 27in monitor']);

    // over what is here: "Replace everything" takes its preferences too
    await showGroup(page, /^ReadySpace/, true);
    await showGroup(page, /^AkroBins/, false);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await openBackupTab(page);
    await chooseFile(importInput(page), 'shelfvis-backup-2026-11-28.json', old);
    await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Replace everything' }).click());
    await expect(toastText(page).last()).toContainText('Replaced everything with the backup (1 layout).');
    await page.keyboard.press('Escape');
    await expect(page.locator('.add-group-name')).toHaveText(['AkroBins']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    expect(await savedBins(page)).toEqual(here);
  });

  for (const size of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
    test(`with many bin sizes and items CUSTOM scrolls inside itself and ADD keeps the larger part, at ${size.width} × ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      const mine = Array.from({ length: 6 }, (_, i) => ({ ...TOTE, id: `mb-${i}`, code: `T${i + 1}`, w: 10 + i }));
      await openWith(page, DEMO, undefined, { ...DEMO_BINS, mine });
      await page.evaluate(([key, lib]) => localStorage.setItem(key, JSON.stringify(lib)), [LIBRARY_KEY, Array.from({ length: 6 }, (_, i) => ({ ...MONITOR, id: `t-${i}`, label: `Thing ${i + 1}` }))] as const);
      await page.reload();
      await expect(customPanel(page).locator('.custom-row')).toHaveCount(12);
      // the rail is the height of the window, and does not scroll as a whole
      const rail = page.locator('.rail');
      expect(await rail.evaluate((el) => el.scrollHeight <= el.clientHeight && el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
      const list = customPanel(page).locator('.custom-list');
      expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      // ADD has more of the room than CUSTOM, and two rows of its cards whole; CUSTOM shows its first two sizes whole
      const add = (await page.locator('.rail-add').boundingBox())!.height;
      const custom = (await customPanel(page).boundingBox())!.height;
      expect(add).toBeGreaterThan(custom);
      for (const code of ['XL', 'L', 'MW', 'MT']) await expect(addCard(page, code)).toBeInViewport({ ratio: 1 });
      for (const code of ['T1', 'T2']) await expect(addCard(page, code)).toBeInViewport({ ratio: 1 });
      await expect(customPanel(page).getByRole('button', { name: 'New', exact: true })).toBeInViewport({ ratio: 1 });
      // nothing on a row is cut short, and the last item can be reached and used
      const cut = await customBins(page).locator('.bin-card-dims, .bin-card-code').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
      expect(cut).toEqual([]);
      await list.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
      await expect(customPanel(page).getByRole('button', { name: /^Place Thing 6:/ })).toBeInViewport({ ratio: 1 });
    });
  }
});
