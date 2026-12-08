import type { Page } from '@playwright/test';
import { exportBackup } from '../src/model/backup';
import { PALETTE } from '../src/model/defaults';
import { ownerRoom } from '../src/model/setup';
import type { Layout } from '../src/model/types';
import {
  addBinButton, addCard, BACKUP_KEY, binMenu, chooseFile, DEMO, dialogs, expect, expectSaved, expectShelf, gotoShelf, LIBRARY_KEY, openFresh, openSetup, openWith, savedLayout, savedStore, setup, SHELF, stageBins, STORE_KEY, test,
  knownSize, toastButton, toastText,
} from './helpers';

const next = (page: Page) => setup(page).getByRole('button', { name: 'Next' });
const nudge = (page: Page) => page.getByRole('status', { name: 'Backup reminder' });
/** Each unit as [code, width, depth, clear height, open?] per shelf, top to bottom. */
const shape = (l: Layout) => l.units.map((u) => u.shelves.map((s) => [s.code, s.w, s.d, s.h, s.open]));
const sizes = (l: Layout) => Object.fromEntries(l.binTypes.map((t) => [t.code, [t.w, t.d, t.h]]));
const empty = (l: Layout) => l.holding.length === 0 && l.units.every((u) => u.shelves.every((s) => s.columns.length === 0));

const READYSPACE = {
  XL: [16.5, 14.75, 7], L: [8.25, 14.75, 7], MW: [11, 11, 5], MT: [8.25, 11, 7], M: [5.5, 11, 5], S: [4.125, 7.375, 3], XS: [4.125, 5.375, 3],
};
const OWNER_UNIT = [['TOP', 70, 22, 24, true], ['T3', 70, 22, 17, false], ['T2', 70, 22, 17, false], ['T1', 70, 22, 17, false]];

/** Type into a size field and leave it, as a person would. */
async function type(page: Page, label: string, value: string) {
  const field = setup(page).getByLabel(label);
  await field.fill(value);
  await field.blur();
}

/** Step 1 with a preset size and one spacing for all tiers. Leaves the setup on step 2. */
async function shelving(page: Page, preset: string, clear: string, top: string) {
  await setup(page).getByRole('button', { name: preset }).click();
  await type(page, 'Clear height between tiers', clear);
  await type(page, 'Max stack height on top', top);
  await next(page).click();
  await expect(setup(page).getByRole('heading', { name: 'Your bins' })).toBeVisible();
}

const binRows = (page: Page) => setup(page).locator('.edit-table tbody tr');
const custom = (page: Page) => binMenu(page).getByRole('menuitem', { name: 'Custom size…' });
/** Open "Add a bin" and pick these known sizes, one after the other; the menu is closed again afterwards. */
async function addKnown(page: Page, ...names: string[]) {
  await addBinButton(page).click();
  for (const name of names) await knownSize(page, name).click();
  await page.keyboard.press('Escape');
  await expect(binMenu(page)).toHaveCount(0);
}
/** Open "Add a bin" and take a whole line ("ReadySpace", "AkroBins"). */
async function addLine(page: Page, line: string, button: string) {
  await addBinButton(page).click();
  await binMenu(page).getByRole('group', { name: line }).getByRole('menuitem', { name: button }).click();
  await page.keyboard.press('Escape');
}
/** A row of one's own: "Custom size…", then its code, name and sizes typed in. */
async function addOwn(page: Page, code: string, name: string, [w, d, h]: [string, string, string]) {
  await addBinButton(page).click();
  await custom(page).click();
  const row = binRows(page).last();
  await row.getByLabel('Code').fill(code);
  await row.getByLabel('Name').fill(name);
  for (const [label, v] of [['Width', w], ['Depth', d], ['Height', h]]) await row.getByLabel(label).fill(v);
  await row.getByLabel('Height').blur();
}

test.describe('first visit', () => {
  test('the setup is the whole page and cannot be put aside', async ({ page }) => {
    await openFresh(page);
    await expect(setup(page).getByRole('heading', { name: 'Set up your storage room' })).toBeVisible();
    await expect(setup(page).locator('.setup-steps li')).toHaveText(['1Shelving', '2Bins', '3Your data']);
    // no way to close it: no close button, Esc does nothing, and there is nothing behind it to click
    await expect(setup(page).getByRole('button', { name: /close/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(setup(page)).toBeVisible();
    await expect(page.locator('.app')).toHaveCount(0);
    // it is the only wall: the help does not open on top of it
    await expect(dialogs(page)).toHaveCount(0);
    // nothing has been saved, so coming back shows it again
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBeNull();
    await page.reload();
    await expect(setup(page)).toBeVisible();
    // the developer's way past it is on every step, small and in the corner
    const skip = setup(page).getByRole('button', { name: 'dev: load defaults' });
    await expect(skip).toBeVisible();
    const box = (await skip.boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.x + box.width).toBeGreaterThan(view.width - 40);
    expect(box.y + box.height).toBeGreaterThan(view.height - 40);
    expect(await skip.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(11);
  });

  test('nothing is invented: Next asks for every measurement that is missing, of the shelving and of a bin', async ({ page }) => {
    await openFresh(page);
    for (const label of ['Shelf width', 'Shelf depth', 'Clear height between tiers', 'Max stack height on top']) await expect(setup(page).getByLabel(label)).toHaveValue('');
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['Enter the width', 'Enter the depth', 'Measure and enter it', 'Enter a height', 'Fill in what is marked in red.']);
    await expect(setup(page).getByLabel('Shelf width')).toBeFocused();
    // a size that cannot be right is refused where it is typed
    await type(page, 'Shelf width', '500');
    await expect(setup(page).locator('.field-err').first()).toHaveText('At most 240″');
    await type(page, 'Shelf width', 'wide');
    await expect(setup(page).locator('.field-err').first()).toHaveText('e.g. 14.75 or 14 3/4');
    await next(page).click();
    await expect(setup(page).getByRole('heading', { name: 'How big is a shelf?' })).toBeVisible();

    await shelving(page, 'Wire shelving 36 × 18', '14', '20');
    // a size of one's own starts with nothing in it, and is not complained about while it is being typed
    await addBinButton(page).click();
    await custom(page).click();
    const row = binRows(page).first();
    await expect(row.getByLabel('Code')).toBeFocused();
    for (const label of ['Code', 'Name', 'Width', 'Depth', 'Height']) await expect(row.getByLabel(label)).toHaveValue('');
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['Give it a code', 'Needed', 'Needed', 'Needed', 'Fill in what is marked in red.']);
    await expect(row.getByLabel('Code')).toBeFocused();
    await expect(setup(page).getByRole('heading', { name: 'Your bins' })).toBeVisible();
    // half a row is not enough either
    await row.getByLabel('Code').fill('tote');
    await row.getByLabel('Width').fill('15');
    await row.getByLabel('Depth').fill('deep');
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['e.g. 14.75 or 14 3/4', 'Needed', 'Fill in what is marked in red.']);
    await expect(setup(page).getByRole('heading', { name: 'Your bins' })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBeNull();
  });

  test('a shelving preset and ReadySpace make the room that was described', async ({ page }) => {
    await openFresh(page);
    await setup(page).getByRole('button', { name: 'One more: Shelving units' }).click();
    await setup(page).getByRole('button', { name: 'Wire shelving 48 × 24' }).click();
    // the preset fills in width and depth, and nothing else
    await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
    await expect(setup(page).getByLabel('Shelf depth')).toHaveValue('24');
    await expect(setup(page).getByLabel('Clear height between tiers')).toHaveValue('');
    await expect(setup(page)).toContainText('The sizes above are the nominal ones on the box');
    await type(page, 'Clear height between tiers', '15 1/2');
    await type(page, 'Max stack height on top', '20');
    // the drawing follows what is typed
    await expect(setup(page).locator('.unit-sketch')).toContainText('Tier 3 · 15.5″');
    await expect(setup(page).locator('.unit-sketch')).toContainText('48″ wide × 24″ deep');
    await expect(setup(page).locator('.setup-preview-cap')).toHaveText('2 units like this one');
    await next(page).click();

    await addLine(page, 'ReadySpace', 'Add all 7');
    await expect(binRows(page)).toHaveCount(7);
    await expect(setup(page)).toContainText('Known sizes are the makers’ published outside dimensions, so measure your own bins where a fit is tight.');
    await next(page).click();

    // the last step says where the data lives, in plain words
    await expect(setup(page).locator('.data-notes li')).toHaveText([
      'In this browser only. Nothing is sent anywhere, and there is no account.',
      'Clearing this site’s browser data deletes it.',
      'Safari can delete it if you do not open ShelfVis for 7 days.',
      'So download a backup now and then (Export → Backup & import). ShelfVis reminds you when the last one is more than a week old.',
    ]);
    await expect(setup(page).locator('.summary-list li')).toHaveText([
      '2 units, 48 × 24″',
      '3 tiers (15.5″ clear), under an open top (up to 20″)',
      '7 bin sizes: XL, L, MW, MT, M, S, XS',
    ]);
    await setup(page).getByRole('button', { name: 'Create my room' }).click();

    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(page.locator('.room-unit')).toHaveCount(2);
    // the help does not open as a second wall: one message points at it
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page)).toHaveText(['Your room is ready. Click a size under Add to place a bin. The ? button explains the rest.']);
    const unit = [['TOP', 48, 24, 20, true], ['T3', 48, 24, 15.5, false], ['T2', 48, 24, 15.5, false], ['T1', 48, 24, 15.5, false]];
    await expectSaved(page, (l) => {
      expect(l.name).toBe('Default');
      expect(shape(l)).toEqual([unit, unit]);
      expect(sizes(l)).toEqual(READYSPACE);
      expect(l.settings).toEqual({ gap: 0, headroom: 0, snap: 0.25, codes: 'id+position' });
      expect(empty(l)).toBe(true);
    });
    expect((await savedStore(page)).layouts).toHaveLength(1);
    await toastButton(page, 'How it works').click();
    await expect(dialogs(page)).toHaveAccessibleName('How ShelfVis works');
    await page.keyboard.press('Escape');

    // it is an ordinary room, and the setup is done for good
    await addCard(page, 'XL').click();
    await expect(stageBins(page)).toHaveCount(1);
    await expectSaved(page, (l) => expect(empty(l)).toBe(false));
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(setup(page)).toHaveCount(0);
    await expect(dialogs(page)).toHaveCount(0);
    await expect(stageBins(page)).toHaveCount(1);
  });

  test('tiers with different spacing, no open top, and bin sizes of one’s own', async ({ page }) => {
    await openFresh(page);
    await setup(page).getByRole('button', { name: 'Custom' }).click();
    await expect(setup(page).getByLabel('Shelf width')).toBeFocused();
    await type(page, 'Shelf width', '31 1/2');
    await type(page, 'Shelf depth', '11');
    await setup(page).getByRole('button', { name: 'One more: Tiers per unit' }).click();
    await type(page, 'Clear height between tiers', '12');
    await setup(page).getByText('Tiers have different spacing').click();
    // each tier starts from the common height
    for (const label of ['Tier 4 (highest)', 'Tier 3', 'Tier 2', 'Tier 1 (lowest)']) await expect(setup(page).getByLabel(label)).toHaveValue('12');
    await expect(setup(page).getByLabel('Clear height between tiers')).toHaveCount(0);
    await type(page, 'Tier 4 (highest)', '9');
    await type(page, 'Tier 1 (lowest)', '18');
    await type(page, 'Tier 2', '');
    await setup(page).getByRole('radiogroup', { name: 'Open top' }).getByText('No', { exact: true }).click();
    await expect(setup(page).getByRole('radio', { name: 'No', exact: true })).toBeChecked();
    await expect(setup(page).getByLabel('Max stack height on top')).toHaveCount(0);
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['Measure and enter it', 'Fill in what is marked in red.']);
    await type(page, 'Tier 2', '13.25');
    await expect(setup(page).locator('.unit-sketch')).toContainText('Tier 1 · 18″');
    await next(page).click();

    await expect(setup(page).locator('.setup-empty')).toHaveText('Add the bins you own. Pick a known size or type your own.');
    const rows = binRows(page);
    await addOwn(page, 'tote', 'Grey tote', ['15', '21 1/4', '12.5']);
    for (let i = 0; i < 2; i++) {
      await addBinButton(page).click();
      await custom(page).click();
    }
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2).getByLabel('Code')).toBeFocused();
    // the same code twice is said at once, and a row can be taken out again
    await rows.nth(1).getByLabel('Code').fill('TOTE');
    await expect(rows.nth(0).locator('.field-err')).toHaveText('Another size is also called TOTE');
    await next(page).click();
    await expect(setup(page).getByRole('heading', { name: 'Your bins' })).toBeVisible();
    await setup(page).getByRole('button', { name: 'Delete TOTE' }).nth(1).click();
    await setup(page).getByRole('button', { name: 'Delete this size' }).click();
    await expect(rows).toHaveCount(1);
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await next(page).click();

    await expect(setup(page).locator('.summary-list li')).toHaveText(['1 unit, 31.5 × 11″', '4 tiers (9, 12, 13.25, 18″ clear, highest first), nothing on top', '1 bin size: TOTE']);
    await setup(page).getByLabel('Name').fill('Hall closet');
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Hall closet');
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(4);
    await expectSaved(page, (l) => {
      expect(shape(l)).toEqual([[['T4', 31.5, 11, 9, false], ['T3', 31.5, 11, 12, false], ['T2', 31.5, 11, 13.25, false], ['T1', 31.5, 11, 18, false]]]);
      expect(l.binTypes.map((t) => [t.code, t.name, t.w, t.d, t.h, t.overlap, t.owned])).toEqual([['TOTE', 'Grey tote', 15, 21.25, 12.5, 0, null]]);
    });
    await expect(addCard(page, 'TOTE')).toBeVisible();
  });

  test('a whole line of AkroBins: twelve sizes, each still editable before the room is made; going back keeps what was typed', async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Steel garage shelving 48 × 24', '14', '24');
    await addLine(page, 'AkroBins', 'Add all 12');
    const rows = binRows(page);
    await expect(rows).toHaveCount(12);
    await expect(rows.nth(0).getByLabel('Code')).toHaveValue('210');
    await expect(rows.nth(0).getByLabel('Name')).toHaveValue('AkroBin 30210');
    const depth = rows.nth(0).locator('.inch-wrap input').nth(1);
    await expect(depth).toHaveValue('5.375');
    await depth.fill('5.5');
    await depth.blur();
    // back a step and forward: the list and the edit are still there
    await setup(page).getByRole('button', { name: 'Back' }).click();
    await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
    await expect(setup(page).getByRole('button', { name: 'Steel garage shelving 48 × 24' })).toHaveAttribute('aria-pressed', 'true');
    await next(page).click();
    await expect(rows).toHaveCount(12);
    await expect(depth).toHaveValue('5.5');
    // a size corrected to one's own measurement is still that preset: it is not offered a second time
    await addBinButton(page).click();
    await expect(knownSize(page, 'AkroBin 30210')).toBeDisabled();
    await page.keyboard.press('Escape');
    await next(page).click();
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expectSaved(page, (l) => {
      expect(l.binTypes.map((t) => t.code)).toEqual(['210', '220', '224', '230', '234', '235', '239', '240', '250', '255', '260', '270']);
      expect(sizes(l)['210']).toEqual([4.125, 5.5, 3]);
      expect(sizes(l)['270']).toEqual([16.5, 18, 11]);
      expect(l.binTypes.every((t) => t.overlap === 0 && t.owned === null)).toBe(true);
    });
    await expect(addCard(page, '270')).toBeVisible();
  });

  test('the developer’s shortcut loads the owner’s room: 4 units of 70 × 22, open top 24 over three tiers of 17, ReadySpace sizes', async ({ page }) => {
    await openFresh(page);
    await setup(page).getByRole('button', { name: 'Wire shelving 36 × 14' }).click();
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(page.locator('.room-unit')).toHaveCount(4);
    await expect(dialogs(page)).toHaveCount(0);
    await expectSaved(page, (l) => {
      expect(shape(l)).toEqual([OWNER_UNIT, OWNER_UNIT, OWNER_UNIT, OWNER_UNIT]);
      expect(sizes(l)).toEqual(READYSPACE);
      expect(l.settings).toEqual({ gap: 0, headroom: 0, snap: 0.25, codes: 'id+position' });
      expect(empty(l)).toBe(true);
      expect(l.lastRef).toEqual({ bin: 0, item: 0 });
    });
    await page.reload();
    await expect(page.locator('.room-unit')).toHaveCount(4);
    await expect(setup(page)).toHaveCount(0);
  });

  test('the link is there on the later steps too', async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Wire shelving 36 × 14', '12', '12');
    await expect(setup(page).getByRole('button', { name: 'dev: load defaults' })).toBeVisible();
    await expect(setup(page).getByRole('button', { name: 'dev: load defaults' })).toBeVisible();
    await setup(page).getByRole('button', { name: 'Skip for now' }).click();
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(page.locator('.room-unit')).toHaveCount(4);
  });
});

test.describe('your bins', () => {
  test.beforeEach(async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Wire shelving 48 × 24', '15', '20');
  });

  test('sizes from two makers and one of one’s own make one list, each with its own colour', async ({ page }) => {
    await expect(setup(page).locator('.setup-empty')).toHaveText('Add the bins you own. Pick a known size or type your own.');
    await addBinButton(page).click();
    // a size of one's own comes first, then each maker's sizes with their code, name and size
    await expect(binMenu(page).getByRole('menuitem').first()).toHaveText(/^Custom size…/);
    await expect(binMenu(page).getByRole('group')).toHaveCount(2);
    await expect(binMenu(page).getByRole('group', { name: 'ReadySpace' }).getByRole('menuitem')).toHaveCount(8);
    await expect(binMenu(page).getByRole('group', { name: 'AkroBins' }).getByRole('menuitem')).toHaveCount(13);
    await expect(knownSize(page, 'ReadySpace Extra-Large')).toHaveText('XLReadySpace Extra-Large16.5 × 14.75 × 7″');
    await expect(knownSize(page, 'AkroBin 30239')).toHaveText('239AkroBin 302398.25 × 10.875 × 7″');
    // the menu stays open, so one size after another can be picked
    await knownSize(page, 'ReadySpace Extra-Large').click();
    await expect(binRows(page)).toHaveCount(1);
    await expect(binMenu(page)).toBeVisible();
    await knownSize(page, 'AkroBin 30239').click();
    await expect(binRows(page)).toHaveCount(2);
    // "Custom size…" closes it and puts the cursor in the new row's code
    await custom(page).click();
    await expect(binMenu(page)).toHaveCount(0);
    const own = binRows(page).nth(2);
    await expect(own.getByLabel('Code')).toBeFocused();
    await page.keyboard.type('tote');
    await own.getByLabel('Name').fill('Grey tote');
    for (const [label, v] of [['Width', '15'], ['Depth', '21 1/4'], ['Height', '12.5']]) await own.getByLabel(label).fill(v);
    await own.getByLabel('Height').blur();
    // rows from a preset are filled in, and editable like any other
    await expect(binRows(page).nth(0).getByLabel('Name')).toHaveValue('ReadySpace Extra-Large');
    await expect(binRows(page).nth(1).getByLabel('Depth')).toHaveValue('10.875');
    await binRows(page).nth(1).getByLabel('Name').fill('Red AkroBin');

    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText('3 bin sizes: XL, 239, TOTE');
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expectSaved(page, (l) => {
      expect(l.binTypes.map((t) => [t.code, t.name, t.w, t.d, t.h, t.overlap, t.owned])).toEqual([
        ['XL', 'ReadySpace Extra-Large', 16.5, 14.75, 7, 0, null],
        ['239', 'Red AkroBin', 8.25, 10.875, 7, 0, null],
        ['TOTE', 'Grey tote', 15, 21.25, 12.5, 0, null],
      ]);
      const colours = l.binTypes.map((t) => t.color);
      expect(new Set(colours).size).toBe(3);
      for (const c of colours) expect(PALETTE.map((x) => x.hex)).toContain(c);
      expect(new Set(l.binTypes.map((t) => t.id)).size).toBe(3);
    });
    for (const code of ['XL', '239', 'TOTE']) await expect(addCard(page, code)).toBeVisible();
    await addCard(page, 'TOTE').click();
    await expect(stageBins(page)).toHaveCount(1);
  });

  test('a known size that is in the list says so in the menu and cannot be added twice', async ({ page }) => {
    await addBinButton(page).click();
    const xl = knownSize(page, 'ReadySpace Extra-Large');
    await expect(xl).toBeEnabled();
    await xl.click();
    await expect(xl).toBeDisabled();
    await expect(xl).toHaveText('XLReadySpace Extra-Large Added');
    await expect(xl).toHaveAttribute('aria-disabled', 'true');
    // by mouse or by keyboard: nothing more is added
    await xl.click({ force: true });
    await xl.press('Enter');
    await expect(binRows(page)).toHaveCount(1);
    // the same size from the other maker is another bin, and still on offer
    await expect(knownSize(page, 'AkroBin 30250')).toBeEnabled();
    await expect(binMenu(page).getByRole('group', { name: 'ReadySpace' }).getByRole('menuitem').first()).toHaveText('Add the other 6');
    // still so after the menu was closed and opened again
    await page.keyboard.press('Escape');
    await expect(addBinButton(page)).toBeFocused();
    await addBinButton(page).click();
    await expect(knownSize(page, 'ReadySpace Extra-Large')).toBeDisabled();
    await expect(knownSize(page, 'ReadySpace Large')).toBeEnabled();
  });

  test('"Add all" takes a whole line; deleting a row puts that size back on offer', async ({ page }) => {
    await addBinButton(page).click();
    const line = binMenu(page).getByRole('group', { name: 'ReadySpace' });
    await line.getByRole('menuitem', { name: 'Add all 7' }).click();
    await expect(binRows(page).getByLabel('Code')).toHaveCount(7);
    expect(await binRows(page).getByLabel('Code').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value))).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    await expect(line.getByRole('menuitem').first()).toHaveText('All added');
    await expect(line.getByRole('menuitem').first()).toBeDisabled();
    for (const item of await line.getByRole('menuitem').all()) await expect(item).toBeDisabled();
    await expect(knownSize(page, 'AkroBin 30210')).toBeEnabled();
    await page.keyboard.press('Escape');

    await setup(page).getByRole('button', { name: 'Delete MT' }).click();
    await expect(binRows(page)).toHaveCount(6);
    await addBinButton(page).click();
    await expect(knownSize(page, 'ReadySpace Medium-Tall')).toBeEnabled();
    await expect(knownSize(page, 'ReadySpace Medium-Tall')).toHaveText('MTReadySpace Medium-Tall8.25 × 11 × 7″');
    await expect(knownSize(page, 'ReadySpace Medium-Wide')).toBeDisabled();
    await expect(line.getByRole('menuitem').first()).toHaveText('Add the other 1');
    await line.getByRole('menuitem').first().click();
    await expect(binRows(page)).toHaveCount(7);
    await expect(binRows(page).last().getByLabel('Code')).toHaveValue('MT');
    await expect(line.getByRole('menuitem').first()).toHaveText('All added');
  });

  test('a known size whose code is taken gets a code of its own; a code typed twice still stops Next', async ({ page }) => {
    await addOwn(page, 'xl', 'My big crate', ['20', '20', '10']);
    await addKnown(page, 'ReadySpace Extra-Large', 'ReadySpace Large');
    const codes = binRows(page).getByLabel('Code');
    await expect(codes.nth(0)).toHaveValue('XL');
    await expect(codes.nth(1)).toHaveValue('XL-2');
    await expect(codes.nth(2)).toHaveValue('L');
    await expect(binRows(page).nth(1).getByLabel('Name')).toHaveValue('ReadySpace Extra-Large');
    await expect(setup(page).locator('.field-err')).toHaveCount(0);

    await codes.nth(2).fill('xl');
    await expect(setup(page).locator('.field-err')).toHaveText(['Another size is also called XL', 'Another size is also called XL']);
    await next(page).click();
    await expect(setup(page).getByRole('heading', { name: 'Your bins' })).toBeVisible();
    await expect(setup(page).locator('.setup-foot .field-err')).toHaveText('Fill in what is marked in red.');
    // the cursor goes to the first of the two
    await expect(codes.nth(0)).toBeFocused();
    await codes.nth(2).fill('L');
    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText('3 bin sizes: XL, XL-2, L');
  });

  test('the menu works from the keyboard, and Esc closes the menu, not what is around it', async ({ page }) => {
    await addBinButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(custom(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(binMenu(page).getByRole('menuitem', { name: 'Add all 7' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(knownSize(page, 'ReadySpace Extra-Large')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(binRows(page)).toHaveCount(1);
    await page.keyboard.press('End');
    await expect(knownSize(page, 'AkroBin 30270')).toBeFocused();
    await page.keyboard.press(' ');
    await expect(binRows(page)).toHaveCount(2);
    await page.keyboard.press('ArrowDown');
    await expect(custom(page)).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await expect(knownSize(page, 'AkroBin 30270')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(binMenu(page)).toHaveCount(0);
    await expect(addBinButton(page)).toBeFocused();
    await expect(addBinButton(page)).toHaveAttribute('aria-expanded', 'false');
    // a click elsewhere closes it as well
    await addBinButton(page).click();
    await setup(page).getByRole('heading', { name: 'Your bins' }).click();
    await expect(binMenu(page)).toHaveCount(0);
    await expect(binRows(page)).toHaveCount(2);
  });

  test('no bins at all is allowed: "Skip for now", and they can be added in the app', async ({ page }) => {
    await expect(next(page)).toHaveCount(0);
    await expect(setup(page).locator('.setup-foot-hint')).toHaveText('You can add bins later in Setup → Bin sizes.');
    // with a bin in the list it is "Next" again, and without it "Skip for now"
    await addKnown(page, 'ReadySpace Small');
    await expect(next(page)).toBeVisible();
    await expect(setup(page).locator('.setup-foot-hint')).toHaveCount(0);
    await setup(page).getByRole('button', { name: 'Delete S' }).click();
    await setup(page).getByRole('button', { name: 'Skip for now' }).click();

    await expect(setup(page).locator('.summary-list li').last()).toHaveText('No bins yet');
    await expect(setup(page)).toContainText('Next, add your bins in Setup → Bin sizes; they then appear under Add.');
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(toastText(page)).toHaveText(['Your room is ready. Add your bins in Setup → Bin sizes. The ? button explains the rest.']);
    await expectSaved(page, (l) => {
      expect(l.binTypes).toEqual([]);
      expect(shape(l)).toEqual([[['TOP', 48, 24, 20, true], ['T3', 48, 24, 15, false], ['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]]]);
    });
    await expect(page.getByRole('region', { name: 'Add bins' })).toContainText('No bins yet. Add them in Setup → Bin sizes.');
    // and that is where the same picker is
    await openSetup(page, 'Bin sizes');
    await addBinButton(page).click();
    await knownSize(page, 'ReadySpace Medium').click();
    await page.keyboard.press('Escape');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await addCard(page, 'M').click();
    await expect(stageBins(page)).toHaveCount(1);
  });
});

test.describe('Setup → Bin sizes', () => {
  test('the same picker adds a known size, or one of one’s own, to a layout in use', async ({ page }) => {
    await openWith(page);
    await openSetup(page, 'Bin sizes');
    const codes = dialogs(page).getByRole('textbox', { name: 'Code' });
    await expect(codes).toHaveCount(7);
    await expect(dialogs(page)).toContainText('Known sizes are the makers’ published outside dimensions, so measure your own bins where a fit is tight.');
    await addBinButton(page).click();
    // the bins a room started with are the ReadySpace sizes: they are in the list
    const ready = binMenu(page).getByRole('group', { name: 'ReadySpace' });
    await expect(ready.getByRole('menuitem').first()).toHaveText('All added');
    await expect(knownSize(page, 'ReadySpace Extra-Large')).toBeDisabled();
    // the menu is not cut off by the dialog
    const box = (await binMenu(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    expect(box.height).toBeGreaterThan(250);

    await knownSize(page, 'AkroBin 30270').click();
    await expect(codes).toHaveCount(8);
    await expect(knownSize(page, 'AkroBin 30270')).toBeDisabled();
    await knownSize(page, 'AkroBin 30250').click();
    // Esc closes the menu and leaves the dialog open
    await page.keyboard.press('Escape');
    await expect(binMenu(page)).toHaveCount(0);
    await expect(dialogs(page)).toHaveAccessibleName('Bin sizes');
    await expect(codes.nth(7)).toHaveValue('270');
    await expect(codes.nth(8)).toHaveValue('250');
    // here a size of one's own starts with placeholder sizes: a layout in use has no room for a size that is missing
    await addBinButton(page).click();
    await binMenu(page).getByRole('menuitem', { name: 'Custom size…' }).click();
    await expect(codes.nth(9)).toBeFocused();
    await expect(codes.nth(9)).toHaveValue('NEW');
    await page.keyboard.type('crate');
    await expect(codes.nth(9)).toHaveValue('CRATE');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();

    await expectSaved(page, (l) => {
      expect(l.binTypes.slice(0, 7)).toEqual(DEMO.binTypes);
      expect(l.binTypes.slice(7).map((t) => [t.code, t.name, t.w, t.d, t.h, t.overlap, t.owned])).toEqual([
        ['270', 'AkroBin 30270', 16.5, 18, 11, 0, null],
        ['250', 'AkroBin 30250', 16.5, 14.75, 7, 0, null],
        ['CRATE', 'New bin type', 10, 10, 5, 0, null],
      ]);
      // ten sizes, ten colours: the 30250 is blue in its own line, and blue is the XL's here
      expect(new Set(l.binTypes.map((t) => t.color)).size).toBe(10);
    });
    for (const code of ['270', '250', 'CRATE']) await expect(addCard(page, code)).toBeVisible();
    await gotoShelf(page, SHELF.U3_T2);
    await addCard(page, '250').click();
    await expect(stageBins(page)).toHaveCount(1);
    await expectSaved(page, (l) => expect(l.lastRef.bin).toBe(DEMO.lastRef.bin + 1));
    // each addition is one step to undo
    await openSetup(page, 'Bin sizes');
    await addBinButton(page).click();
    await binMenu(page).getByRole('group', { name: 'AkroBins' }).getByRole('menuitem', { name: 'Add the other 10' }).click();
    await expect(codes).toHaveCount(20);
    await page.keyboard.press('Escape');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('ControlOrMeta+z');
    await expectSaved(page, (l) => expect(l.binTypes).toHaveLength(10));
  });
});

/** The hidden input behind "Have a backup file? Restore it". */
const fileInput = (page: Page) => setup(page).locator('input[type=file]');

test.describe('first visit, with a backup file', () => {
  const LIBRARY = [{ id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#475569' }];
  const garage = { ...ownerRoom('Garage'), id: 'l-garage', updatedAt: '2026-11-20T09:00:00.000Z' };

  const BACKUP = exportBackup(
    { activeId: garage.id, layouts: [DEMO, garage] },
    LIBRARY,
    { theme: 'dark', view: { shelfId: garage.units[2].shelves[3].id, depth: true } },
    new Date('2026-11-28T10:00:00Z'),
  );

  test('"Restore it" shows what the file holds, then puts everything back and skips the setup', async ({ page }) => {
    await openFresh(page);
    await expect(setup(page).getByRole('button', { name: 'Have a backup file? Restore it' })).toBeVisible();
    await chooseFile(fileInput(page), 'shelfvis-backup-2026-11-28.json', BACKUP);
    await expect(setup(page).getByRole('heading', { name: 'Restore from a backup' })).toBeVisible();
    await expect(setup(page).locator('.backup-contents-head')).toContainText('Full backup made');
    await expect(setup(page).locator('.backup-contents-head')).toContainText('2 layouts');
    const rows = setup(page).locator('.backup-layouts li');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Demo storage room');
    await expect(rows.nth(0)).toContainText(/4 units · \d+ bins · \d+ items · changed /);
    await expect(rows.nth(1)).toContainText('Garagewas open4 units · 0 bins · 0 items · changed Nov 20, 2026');
    await expect(setup(page).locator('.backup-extras')).toHaveText('Saved custom items: 1 · Preferences (theme and view): included');
    // nothing has happened yet
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBeNull();

    await setup(page).getByRole('button', { name: 'Restore this backup' }).click();
    await expect(setup(page)).toHaveCount(0);
    await expect(toastText(page)).toHaveText(['Restored 2 layouts from your backup.']);
    // the layout that was open is open, on the shelf that was open, with the theme and the depth strip as they were
    await expect(page.locator('.layout-switch-name')).toHaveText('Garage');
    await expectShelf(page, 'Unit 3', 'T1');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Depth', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.custom-name')).toHaveText(['Dell 27in monitor']);
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.activeId).toBe('l-garage');
      expect(store.layouts).toEqual([DEMO, garage]);
    }).toPass();
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LIBRARY_KEY)).toEqual(LIBRARY);
    // the file counts as the last backup, and nothing has changed since: no reminder, now or on the next visit
    await expect(async () => {
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), BACKUP_KEY)).toEqual({ lastBackupAt: '2026-11-28T10:00:00.000Z', changes: false, snoozedUntil: null });
    }).toPass();
    await page.reload();
    await expect(page.locator('.layout-switch-name')).toHaveText('Garage');
    await expect(setup(page)).toHaveCount(0);
    await expect(nudge(page)).toHaveCount(0);
  });

  test('a file that is not a backup says so and changes nothing; "Back to setup" returns to the questions as they were', async ({ page }) => {
    await openFresh(page);
    await setup(page).getByRole('button', { name: 'Wire shelving 60 × 24' }).click();
    await chooseFile(fileInput(page), 'notes.json', '{"hello":"world"}');
    await expect(setup(page).getByRole('alert')).toHaveText('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    await expect(setup(page).getByRole('heading', { name: 'Set up your storage room' })).toBeVisible();

    await chooseFile(fileInput(page), 'backup.json', BACKUP);
    await expect(setup(page).getByRole('alert')).toHaveCount(0);
    await setup(page).getByRole('button', { name: 'Back to setup' }).click();
    await expect(setup(page).getByLabel('Shelf width')).toHaveValue('60');
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBeNull();
  });

  test('a single-layout file from an older version restores too, as the room', async ({ page }, testInfo) => {
    await openFresh(page);
    await fileInput(page).setInputFiles(`${testInfo.project.testDir}/fixtures/demo-v1.shelfvis.json`);
    await expect(setup(page).locator('.backup-contents-head')).toHaveText('One layout (not a full backup)');
    await setup(page).getByRole('button', { name: 'Restore this layout' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(16);
    await expectSaved(page, (l) => expect(l.lastRef.bin).toBeGreaterThan(0));
  });
});

test.describe('later', () => {
  test('"Run setup again" can be closed, and what it makes is a new layout beside the old one', async ({ page }) => {
    await openWith(page);
    await openSetup(page, 'Run setup again…');
    await expect(setup(page).getByRole('heading', { name: 'Set up a new layout' })).toBeVisible();
    // this time it can be put aside: Esc, or the button
    await page.keyboard.press('Escape');
    await expect(setup(page)).toHaveCount(0);
    await openSetup(page, 'Run setup again…');
    await setup(page).getByRole('button', { name: 'Close setup' }).click();
    await expect(setup(page)).toHaveCount(0);
    expect((await savedStore(page)).layouts).toHaveLength(1);

    await openSetup(page, 'Run setup again…');
    // restoring over existing data is not offered here: that is what Export → Backup & import is for
    await expect(setup(page).getByRole('button', { name: /Restore it/ })).toHaveCount(0);
    await shelving(page, 'Wire shelving 72 × 24', '16', '18');
    // the bins start from an empty list here too, whatever the open layout has
    await expect(setup(page).locator('.setup-empty')).toBeVisible();
    await expect(binRows(page)).toHaveCount(0);
    await addLine(page, 'AkroBins', 'Add all 12');
    await next(page).click();
    await expect(setup(page)).toContainText('This adds a new layout and opens it. “Demo storage room” stays as it is.');
    await setup(page).getByRole('button', { name: 'Create the layout' }).click();

    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(toastText(page)).toHaveText(['Now editing "Default". "Demo storage room" is still there, under its name in the top bar.']);
    await expect(page.locator('.room-unit')).toHaveCount(1);
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Default']);
      // the old one is exactly as it was
      expect(store.layouts[0]).toEqual(DEMO);
      expect(shape(store.layouts[1])).toEqual([[['TOP', 72, 24, 18, true], ['T3', 72, 24, 16, false], ['T2', 72, 24, 16, false], ['T1', 72, 24, 16, false]]]);
      expect(store.layouts[1].binTypes).toHaveLength(12);
      expect(store.activeId).toBe(store.layouts[1].id);
    }).toPass();

    // the developer's shortcut, there, also makes a new layout: with a name of its own
    await openSetup(page, 'Run setup again…');
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default 2');
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Default', 'Default 2']);
      expect(shape(store.layouts[2])).toEqual([OWNER_UNIT, OWNER_UNIT, OWNER_UNIT, OWNER_UNIT]);
    }).toPass();
  });

  test('"New layout" copies the shelves, bin sizes and rules of the current one, and nothing that is on them', async ({ page }) => {
    const mine = structuredClone(DEMO);
    mine.units[1].name = 'Back wall';
    mine.units[1].shelves[2] = { ...mine.units[1].shelves[2], name: 'Paint', code: 'P', h: 12.5, columns: [] };
    mine.binTypes[0].owned = 6;
    await openWith(page, mine);
    await page.locator('.layout-switch').click();
    await expect(dialogs(page)).toContainText('A new layout has the same shelves and bin sizes as this one, with nothing on them.');
    await dialogs(page).getByRole('button', { name: 'New layout (same shelves & bins)' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(toastText(page)).toHaveText(['Now editing "Layout 2".']);
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(16);
    await expect(stageBins(page)).toHaveCount(0);
    const copy = await savedLayout(page);
    await expectSaved(page, (l) => expect(l.name).toBe('Layout 2'));
    const fresh = await savedLayout(page);
    expect(fresh.units.map((u) => [u.name, shape({ ...fresh, units: [u] })[0]])).toEqual(mine.units.map((u) => [u.name, shape({ ...mine, units: [u] })[0]]));
    expect(fresh.units.map((u) => u.shelves.map((s) => [s.name, s.code]))).toEqual(mine.units.map((u) => u.shelves.map((s) => [s.name, s.code])));
    expect(fresh.units[1].shelves[2]).toMatchObject({ name: 'Paint', code: 'P', h: 12.5 });
    expect(fresh.binTypes).toEqual(mine.binTypes);
    expect(fresh.binTypes[0].owned).toBe(6);
    expect(fresh.settings).toEqual(mine.settings);
    expect(empty(fresh)).toBe(true);
    expect(fresh.lastRef).toEqual({ bin: 0, item: 0 });
    expect(copy).toBeTruthy();
    // the first bin placed there is B-001 again, and the layout it came from is untouched
    await addCard(page, 'XL').click();
    await expect(page.locator('.inspector-pane .bin-id')).toHaveText('B-001');
    expect((await savedStore(page)).layouts[0]).toEqual(mine);
  });
});
