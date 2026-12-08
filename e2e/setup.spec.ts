import type { Page } from '@playwright/test';
import { ALL_GROUPS, exportBackup } from '../src/model/backup';
import type { BinRegistry } from '../src/model/bins';
import { ownerRoom } from '../src/model/setup';
import type { Layout } from '../src/model/types';
import {
  addBinButton, addCard, addCards, addFilter, addGroup, BACKUP_KEY, BINS_KEY, chooseFile, DEMO, DEMO_BINS, DEMO_BINS_TOTE, customBins, customPanel, dialogs, expect, expectSaved, expectShelf, inspector, LIBRARY_KEY, openFresh, openSetup, openWith, savedBins, savedLayout,
  savedStore, setup, stageBins, STORE_KEY, test, toastButton, toastText, TOTE, VIEW_KEY,
} from './helpers';

const next = (page: Page) => setup(page).getByRole('button', { name: 'Next' });
const skipBins = (page: Page) => setup(page).getByRole('button', { name: 'Skip for now' });
const nudge = (page: Page) => page.getByRole('status', { name: 'Backup reminder' });
/** Each unit as [code, width, depth, clear height, open?] per shelf, top to bottom. */
const shape = (l: Layout) => l.units.map((u) => u.shelves.map((s) => [s.code, s.w, s.d, s.h, s.open]));
/** Custom bins as [code, name, width, depth, height, stack overlap]; nothing when no registry was ever saved. */
const mine = (reg: BinRegistry | null) => (reg?.mine ?? []).map((t) => [t.code, t.name, t.w, t.d, t.h, t.overlap]);
const empty = (l: Layout) => l.holding.length === 0 && l.units.every((u) => u.shelves.every((s) => s.columns.length === 0));

const OWNER_UNIT = [['TOP', 70, 22, 24, true], ['T3', 70, 22, 17, false], ['T2', 70, 22, 17, false], ['T1', 70, 22, 17, false]];
const BUILT_IN = 'Bins: the built-in ReadySpace and AkroBins sizes';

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
  await expect(setup(page).getByRole('heading', { name: 'Bins of your own' })).toBeVisible();
}

const binRows = (page: Page) => setup(page).locator('.edit-table tbody tr');
/** A row of one's own: "Add a bin", then its code, name and sizes typed in. */
async function addOwn(page: Page, code: string, name: string, [w, d, h]: [string, string, string]) {
  await addBinButton(page).click();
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
    const row = binRows(page).first();
    await expect(row.getByLabel('Code')).toBeFocused();
    for (const label of ['Code', 'Name', 'Width', 'Depth', 'Height']) await expect(row.getByLabel(label)).toHaveValue('');
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['Give it a code', 'Needed', 'Needed', 'Needed', 'Fill in what is marked in red.']);
    await expect(row.getByLabel('Code')).toBeFocused();
    await expect(setup(page).getByRole('heading', { name: 'Bins of your own' })).toBeVisible();
    // half a row is not enough either
    await row.getByLabel('Code').fill('tote');
    await row.getByLabel('Width').fill('15');
    await row.getByLabel('Depth').fill('deep');
    await next(page).click();
    await expect(setup(page).locator('.field-err')).toHaveText(['e.g. 14.75 or 14 3/4', 'Needed', 'Fill in what is marked in red.']);
    await expect(setup(page).getByRole('heading', { name: 'Bins of your own' })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBeNull();
    expect(await savedBins(page)).toBeNull();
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

    // no bins to type in: the built-in sizes are there anyway
    await expect(binRows(page)).toHaveCount(0);
    await skipBins(page).click();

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
      BUILT_IN,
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
      expect('binTypes' in l).toBe(false);
      expect(l.settings).toEqual({ gap: 0, headroom: 0, snap: 0.25, codes: 'id+position' });
      expect(empty(l)).toBe(true);
    });
    expect((await savedStore(page)).layouts).toHaveLength(1);
    await toastButton(page, 'How it works').click();
    await expect(dialogs(page)).toHaveAccessibleName('How ShelfVis works');
    await page.keyboard.press('Escape');

    // every built-in size is under Add, in its group, and there is a place for one's own
    await expect(addGroup(page, 'ReadySpace').locator('.bin-card-code')).toHaveText(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    await expect(addGroup(page, 'AkroBins').locator('.bin-card')).toHaveCount(12);
    await expect(customPanel(page).locator('.custom-empty')).toHaveText('Your own bins and saved items.');
    expect(mine(await savedBins(page))).toEqual([]);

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

  test('tiers with different spacing, no open top, and a bin size of one’s own', async ({ page }) => {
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

    const rows = binRows(page);
    await expect(rows).toHaveCount(0);
    await addOwn(page, 'tote', 'Grey tote', ['15', '21 1/4', '12.5']);
    for (let i = 0; i < 2; i++) await addBinButton(page).click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2).getByLabel('Code')).toBeFocused();
    // the same code twice is said at once, and a row can be taken out again
    await rows.nth(1).getByLabel('Code').fill('TOTE');
    await expect(rows.nth(0).locator('.field-err')).toHaveText('Another size is also called TOTE');
    await next(page).click();
    await expect(setup(page).getByRole('heading', { name: 'Bins of your own' })).toBeVisible();
    await setup(page).getByRole('button', { name: 'Delete TOTE' }).nth(1).click();
    await setup(page).getByRole('button', { name: 'Delete this size' }).click();
    await expect(rows).toHaveCount(1);
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await next(page).click();

    await expect(setup(page).locator('.summary-list li')).toHaveText(['1 unit, 31.5 × 11″', '4 tiers (9, 12, 13.25, 18″ clear, highest first), nothing on top', `${BUILT_IN}, and 1 size of your own (TOTE)`]);
    await setup(page).getByLabel('Name').fill('Hall closet');
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Hall closet');
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(4);
    await expectSaved(page, (l) => {
      expect(shape(l)).toEqual([[['T4', 31.5, 11, 9, false], ['T3', 31.5, 11, 12, false], ['T2', 31.5, 11, 13.25, false], ['T1', 31.5, 11, 18, false]]]);
    });
    // the size typed in is one of the Custom bins: it is not part of the layout
    const bins = await savedBins(page);
    expect(mine(bins)).toEqual([['TOTE', 'Grey tote', 15, 21.25, 12.5, 0]]);
    expect(bins!.owned).toEqual({});
    // it is under CUSTOM, not ADD, whose checklist has the two built-in lines and nothing else
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(page.locator('.add-group-title')).toHaveText(['ReadySpace', 'AkroBins']);
    await expect(addCards(page)).toHaveCount(19);
    await expect(page.getByRole('region', { name: 'Add bins' }).getByText('TOTE')).toHaveCount(0);
    await addFilter(page).click();
    await expect(page.getByRole('group', { name: 'Bins shown under Add' }).locator('label')).toHaveText(['ReadySpace (7)', 'AkroBins (12)']);
    await page.keyboard.press('Escape');
  });

  test('going back keeps what was typed; a row that is a built-in size is not added again, and a built-in code on a size of one’s own is said', async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Steel garage shelving 48 × 24', '14', '24');
    // the ReadySpace Large, typed in by someone who did not see that it is built in
    await addOwn(page, 'l', '', ['8 1/4', '14 3/4', '7']);
    // and a crate of one's own that happens to be called XL
    await addOwn(page, 'xl', 'Big crate', ['20', '20', '10']);
    const rows = binRows(page);
    await expect(rows.nth(0).locator('.field-note')).toHaveText('This is the built-in ReadySpace L. It is under Add already, so it is not added again.');
    await expect(rows.nth(1).locator('.field-note')).toHaveText('ReadySpace also uses the code XL. Yours is listed under Custom.');
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    // back a step and forward: the list is still there
    await setup(page).getByRole('button', { name: 'Back' }).click();
    await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
    await expect(setup(page).getByRole('button', { name: 'Steel garage shelving 48 × 24' })).toHaveAttribute('aria-pressed', 'true');
    await next(page).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).getByLabel('Name')).toHaveValue('Big crate');
    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText(`${BUILT_IN}, and 1 size of your own (XL)`);
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    expect(mine(await savedBins(page))).toEqual([['XL', 'Big crate', 20, 20, 10, 0]]);
    // two sizes are called XL now, and Add says which is which
    await expect(addGroup(page, 'ReadySpace').locator('.bin-card')).toHaveCount(7);
    await expect(customBins(page).locator('.custom-bin')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Add XL bin \(ReadySpace\), 16\.5 by 14\.75 by 7 inches/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add XL bin \(Custom bins\), 20 by 20 by 10 inches/ })).toBeVisible();
  });

  test('the developer’s shortcut loads the owner’s room: 4 units of 70 × 22, open top 24 over three tiers of 17, only ReadySpace under Add', async ({ page }) => {
    await openFresh(page);
    await setup(page).getByRole('button', { name: 'Wire shelving 36 × 14' }).click();
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(page.locator('.room-unit')).toHaveCount(4);
    await expect(dialogs(page)).toHaveCount(0);
    await expectSaved(page, (l) => {
      expect(shape(l)).toEqual([OWNER_UNIT, OWNER_UNIT, OWNER_UNIT, OWNER_UNIT]);
      expect(l.settings).toEqual({ gap: 0, headroom: 0, snap: 0.25, codes: 'id+position' });
      expect(empty(l)).toBe(true);
      expect(l.lastRef).toEqual({ bin: 0, item: 0 });
    });
    // Add shows the ReadySpace sizes; AkroBins are a tick away
    const add = async () => {
      await expect(addGroup(page, 'ReadySpace').locator('.bin-card')).toHaveCount(7);
      await expect(addGroup(page, 'AkroBins')).toHaveCount(0);
      await expect(addFilter(page)).toHaveText('ReadySpace');
    };
    await add();
    await expect(async () => {
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).add, VIEW_KEY)).toEqual({ readyspace: true, akrobins: false });
    }).toPass();
    await page.reload();
    await expect(page.locator('.room-unit')).toHaveCount(4);
    await expect(setup(page)).toHaveCount(0);
    await add();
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
test.describe('bins of your own', () => {
  test.beforeEach(async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Wire shelving 48 × 24', '15', '20');
  });

  test('the step asks only for sizes that are not built in: nothing to pick from, just "Add a bin"', async ({ page }) => {
    const card = setup(page).getByRole('region', { name: 'Your bins' });
    await expect(card.locator('.setup-lead')).toHaveText('ReadySpace and AkroBins sizes are built in; you’ll find them under Add. Add here only bins that aren’t in those lists: they appear under Custom, in every layout.');
    await expect(binRows(page)).toHaveCount(0);
    // one plain button: no menu behind it, and no list of the makers' sizes anywhere
    await expect(card.getByRole('button')).toHaveText(['Add a bin']);
    expect(await addBinButton(page).getAttribute('aria-haspopup')).toBeNull();
    await addBinButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(card).not.toContainText('Extra-Large');
    await expect(card).not.toContainText('30210');
    // it added an empty row, with the cursor in its code
    await expect(binRows(page)).toHaveCount(1);
    const own = binRows(page).first();
    await expect(own.getByLabel('Code')).toBeFocused();
    for (const label of ['Code', 'Name', 'Width', 'Depth', 'Height']) await expect(own.getByLabel(label)).toHaveValue('');
    // each press is another row; a row can be taken out again
    await addBinButton(page).click();
    await expect(binRows(page)).toHaveCount(2);
    await expect(binRows(page).nth(1).getByLabel('Code')).toBeFocused();
    await setup(page).getByRole('button', { name: 'Delete this size' }).first().click();
    await expect(binRows(page)).toHaveCount(1);
  });

  test('one size of one’s own: Add has ReadySpace and AkroBins, Custom has the size, and a bin of each goes on the same shelf', async ({ page }) => {
    await addOwn(page, 'tote', 'Grey tote', ['15', '21 1/4', '12.5']);
    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText(`${BUILT_IN}, and 1 size of your own (TOTE)`);
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');

    // both built-in lines are shown to someone new
    await expect(page.locator('.add-group-title')).toHaveText(['ReadySpace', 'AkroBins']);
    await expect(addFilter(page)).toHaveText('ReadySpace, AkroBins');
    await expect(addGroup(page, 'ReadySpace').locator('.bin-card-code')).toHaveText(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    await expect(addGroup(page, 'AkroBins').locator('.bin-card-code')).toHaveText(['30210', '30220', '30224', '30230', '30234', '30235', '30239', '30240', '30250', '30255', '30260', '30270']);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(addCards(page)).toHaveCount(19);
    const tote = (await savedBins(page))!.mine[0];
    expect([tote.code, tote.name, tote.w, tote.d, tote.h]).toEqual(['TOTE', 'Grey tote', 15, 21.25, 12.5]);

    // the shelf in view is 48 wide under 15 of clear height: an AkroBin, a ReadySpace bin and the tote stand side by side
    await addCard(page, '30239').click();
    await expect(inspector(page)).toContainText('30239 bin · AkroBins');
    await addCard(page, 'XL').click();
    await expect(inspector(page)).toContainText('XL bin · ReadySpace');
    await addCard(page, 'TOTE').click();
    await expect(inspector(page)).toContainText('TOTE bin · Custom');
    await expect(stageBins(page)).toHaveCount(3);
    await expectSaved(page, (l) => {
      expect(l.units[0].shelves[1].columns.map((c) => (c.kind === 'stack' ? [c.typeId, c.x] : null))).toEqual([['akro-30239', 0], ['rs-xl', 8.25], [tote.id, 24.75]]);
      expect(l.lastRef.bin).toBe(3);
    });
    // nothing is wrong with any of them
    await expect(page.locator('.rail .problems li')).toHaveCount(0);
    // the cards count what is planned
    for (const code of ['30239', 'XL', 'TOTE']) await expect(addCard(page, code).locator('.bin-card-n')).toHaveText('1');
    await page.reload();
    await expect(stageBins(page)).toHaveCount(3);
    await expect(addCards(page)).toHaveCount(19);
    await expect(addCard(page, 'TOTE').locator('.bin-card-n')).toHaveText('1');
  });

  test('a code typed twice stops Next; a code that a built-in size has is allowed', async ({ page }) => {
    await addOwn(page, 'crate', 'Crate', ['20', '20', '10']);
    await addOwn(page, 'Crate', '', ['12', '12', '6']);
    const codes = binRows(page).getByLabel('Code');
    await expect(setup(page).locator('.field-err')).toHaveText(['Another size is also called CRATE', 'Another size is also called CRATE']);
    await next(page).click();
    await expect(setup(page).getByRole('heading', { name: 'Bins of your own' })).toBeVisible();
    await expect(setup(page).locator('.setup-foot .field-err')).toHaveText('Fill in what is marked in red.');
    // the cursor goes to the first of the two
    await expect(codes.nth(0)).toBeFocused();
    await codes.nth(1).fill('30239');
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await expect(binRows(page).nth(1).locator('.field-note')).toHaveText('AkroBins also uses the code 30239. Yours is listed under Custom.');
    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText(`${BUILT_IN}, and 2 sizes of your own (CRATE, 30239)`);
  });

  test('no bins of one’s own is fine: "Skip for now", and one can be added in the app later', async ({ page }) => {
    await expect(next(page)).toHaveCount(0);
    await expect(setup(page).locator('.setup-foot-hint')).toHaveText('You can add your own sizes later, under Custom.');
    // with a row in the list it is "Next" again, and without it "Skip for now"
    await addBinButton(page).click();
    await expect(next(page)).toBeVisible();
    await expect(setup(page).locator('.setup-foot-hint')).toHaveCount(0);
    await setup(page).getByRole('button', { name: 'Delete this size' }).click();
    await skipBins(page).click();

    await expect(setup(page).locator('.summary-list li').last()).toHaveText(BUILT_IN);
    await expect(setup(page)).toContainText('Next, click a size under Add to put a bin on the shelf.');
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default');
    await expect(toastText(page)).toHaveText(['Your room is ready. Click a size under Add to place a bin. The ? button explains the rest.']);
    await expectSaved(page, (l) => {
      expect('binTypes' in l).toBe(false);
      expect(shape(l)).toEqual([[['TOP', 48, 24, 20, true], ['T3', 48, 24, 15, false], ['T2', 48, 24, 15, false], ['T1', 48, 24, 15, false]]]);
    });
    expect(mine(await savedBins(page))).toEqual([]);
    // CUSTOM says what will be listed there; Setup → Bins is one of the two places a size of one's own is added
    await expect(customPanel(page).locator('.custom-empty')).toHaveText('Your own bins and saved items.');
    await openSetup(page, 'Bins');
    await addBinButton(page).click();
    const code = dialogs(page).getByRole('textbox', { name: 'Code' });
    await expect(code).toBeFocused();
    await expect(code).toHaveValue('NEW');
    await page.keyboard.type('crate');
    await expect(code).toHaveValue('CRATE');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await addCard(page, 'CRATE').click();
    await expect(stageBins(page)).toHaveCount(1);
  });
});

});

/** The hidden input behind "Have a backup file? Restore it". */
const fileInput = (page: Page) => setup(page).locator('input[type=file]');

test.describe('first visit, with a backup file', () => {
  const LIBRARY = [{ id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#475569' }];
  const garage = { ...ownerRoom('Garage'), id: 'l-garage', updatedAt: '2026-11-20T09:00:00.000Z' };
  /** The demo room's owned counts, and a size of one's own. */
  const BINS = DEMO_BINS_TOTE;

  const BACKUP = exportBackup(
    { activeId: garage.id, layouts: [DEMO, garage] },
    BINS,
    LIBRARY,
    { theme: 'dark', view: { shelfId: garage.units[2].shelves[3].id, depth: true }, add: { ...ALL_GROUPS, akrobins: false } },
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
    await expect(setup(page).locator('.backup-extras')).toHaveText('Custom bins: 1 · Saved custom items: 1 · Preferences (theme and view): included');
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
    // the bin sizes of one's own, how many are owned, and which groups Add shows are back as well
    expect(await savedBins(page)).toEqual(BINS);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(addGroup(page, 'ReadySpace').locator('.bin-card')).toHaveCount(7);
    await expect(addGroup(page, 'AkroBins')).toHaveCount(0);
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
    expect(await page.evaluate((key) => localStorage.getItem(key), BINS_KEY)).toBeNull();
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
  test('"Run setup again" can be closed, and what it makes is a new layout beside the old one; a size that is there already is not added twice', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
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
    // the bins step is the same as the first time: only for sizes that are not there yet, and it says which of one's own there are
    await expect(binRows(page)).toHaveCount(0);
    await expect(setup(page).getByRole('button', { name: 'Skip for now' })).toBeVisible();
    await expect(setup(page).getByRole('region', { name: 'Your bins' })).toContainText('You have 1 size of your own already (TOTE); it is in every layout.');
    // the same code on another size is refused at once
    await addOwn(page, 'tote', 'Tote again', ['10', '10', '10']);
    await expect(setup(page).locator('.field-err')).toHaveText(['You already have a TOTE (15 × 21.25 × 12.5″). Give this one another code.']);
    // the very same tote is not an error, and not a second tote
    const row = binRows(page).first();
    for (const [label, v] of [['Width', '15'], ['Depth', '21 1/4'], ['Height', '12.5']]) await row.getByLabel(label).fill(v);
    await row.getByLabel('Height').blur();
    await expect(setup(page).locator('.field-err')).toHaveCount(0);
    await expect(row.locator('.field-note')).toHaveText('You have this size already, under Custom. It is not added again.');
    await addOwn(page, 'crate', 'Parts crate', ['12', '12', '8']);
    await next(page).click();
    await expect(setup(page).locator('.summary-list li').last()).toHaveText(`${BUILT_IN}, and 1 size of your own (CRATE)`);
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
      expect('binTypes' in store.layouts[1]).toBe(false);
      expect(store.activeId).toBe(store.layouts[1].id);
    }).toPass();
    // Custom bins: the tote as it was, and the crate; what is owned is untouched
    const bins = (await savedBins(page))!;
    expect(bins.mine[0]).toEqual(TOTE);
    expect(mine(bins)).toEqual([['TOTE', 'Grey tote', 15, 21.25, 12.5, 0], ['CRATE', 'Parts crate', 12, 12, 8, 0]]);
    expect(bins.owned).toEqual(DEMO_BINS.owned);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE', 'CRATE']);

    // the developer's shortcut, there, also makes a new layout: with a name of its own
    await openSetup(page, 'Run setup again…');
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Default 2');
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Default', 'Default 2']);
      expect(shape(store.layouts[2])).toEqual([OWNER_UNIT, OWNER_UNIT, OWNER_UNIT, OWNER_UNIT]);
    }).toPass();
    expect(mine(await savedBins(page))).toHaveLength(2);
  });

  test('"New layout" copies the shelves and rules of the current one, and nothing that is on them; the bin sizes are the same ones', async ({ page }) => {
    const room = structuredClone(DEMO);
    room.units[1].name = 'Back wall';
    room.units[1].shelves[2] = { ...room.units[1].shelves[2], name: 'Paint', code: 'P', h: 12.5, columns: [] };
    await openWith(page, room, undefined, DEMO_BINS_TOTE);
    await expect(addCard(page, 'XL').locator('.bin-card-n')).toHaveText('9/6');
    await page.locator('.layout-switch').click();
    await expect(dialogs(page)).toContainText('A new layout has the same shelves as this one, with nothing on them. Bin sizes and how many you own are the same in every layout.');
    await dialogs(page).getByRole('button', { name: 'New layout (same shelves)' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(toastText(page)).toHaveText(['Now editing "Layout 2".']);
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(16);
    await expect(stageBins(page)).toHaveCount(0);
    await expectSaved(page, (l) => expect(l.name).toBe('Layout 2'));
    const fresh = await savedLayout(page);
    expect(fresh.units.map((u) => [u.name, shape({ ...fresh, units: [u] })[0]])).toEqual(room.units.map((u) => [u.name, shape({ ...room, units: [u] })[0]]));
    expect(fresh.units.map((u) => u.shelves.map((s) => [s.name, s.code]))).toEqual(room.units.map((u) => u.shelves.map((s) => [s.name, s.code])));
    expect(fresh.units[1].shelves[2]).toMatchObject({ name: 'Paint', code: 'P', h: 12.5 });
    expect('binTypes' in fresh).toBe(false);
    expect(fresh.settings).toEqual(room.settings);
    expect(empty(fresh)).toBe(true);
    expect(fresh.lastRef).toEqual({ bin: 0, item: 0 });
    // the sizes under Add and Custom are the same ones, with the same number owned; the count is this layout's
    await expect(addCards(page)).toHaveCount(19);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    await expect(addCard(page, 'XL').locator('.bin-card-n')).toHaveText('0/6');
    // the first bin placed there is B-001 again, and the layout it came from is untouched
    await addCard(page, 'XL').click();
    await expect(page.locator('.inspector-pane .bin-id')).toHaveText('B-001');
    await expect(addCard(page, 'XL').locator('.bin-card-n')).toHaveText('1/6');
    expect((await savedStore(page)).layouts[0]).toEqual(room);
    expect(await savedBins(page)).toEqual(DEMO_BINS_TOTE);
  });
});
