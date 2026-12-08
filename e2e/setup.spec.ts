import type { Page } from '@playwright/test';
import { exportBackup } from '../src/model/backup';
import { ownerRoom } from '../src/model/setup';
import type { Layout } from '../src/model/types';
import {
  addCard, BACKUP_KEY, chooseFile, DEMO, dialogs, expect, expectSaved, expectShelf, LIBRARY_KEY, openFresh, openSetup, openWith, savedLayout, savedStore, setup, stageBins, STORE_KEY, test,
  toastButton, toastText,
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
  await expect(setup(page).getByRole('heading', { name: 'Which bins do you use?' })).toBeVisible();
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

  test('nothing is invented: Next asks for every measurement that is missing, and for a starting point for the bins', async ({ page }) => {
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
    await next(page).click();
    await expect(setup(page).locator('.setup-need')).toHaveText('Choose one of the three to go on.');
    await expect(setup(page).getByRole('heading', { name: 'Which bins do you use?' })).toBeVisible();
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

    await setup(page).getByRole('radio', { name: /^ReadySpace/ }).check();
    await expect(setup(page).locator('.edit-table tbody tr')).toHaveCount(7);
    await expect(setup(page)).toContainText('the maker’s published outside dimensions');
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
    await expect(page.locator('.layout-switch-name')).toHaveText('My storage room');
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(page.locator('.room-unit')).toHaveCount(2);
    // the help does not open as a second wall: one message points at it
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page)).toHaveText(['Your room is ready. Click a size under Add to place a bin. The ? button explains the rest.']);
    const unit = [['TOP', 48, 24, 20, true], ['T3', 48, 24, 15.5, false], ['T2', 48, 24, 15.5, false], ['T1', 48, 24, 15.5, false]];
    await expectSaved(page, (l) => {
      expect(l.name).toBe('My storage room');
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
    await expect(page.locator('.layout-switch-name')).toHaveText('My storage room');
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

    await setup(page).getByRole('radio', { name: /^I’ll add my own/ }).check();
    await expect(setup(page).locator('.setup-empty')).toHaveText('No sizes yet. Add them here, or later in Setup → Bin sizes.');
    const rows = setup(page).locator('.edit-table tbody tr');
    for (let i = 0; i < 3; i++) await setup(page).getByRole('button', { name: 'Add a size' }).click();
    await expect(rows).toHaveCount(3);
    await rows.nth(0).getByLabel('Code').fill('tote');
    await rows.nth(0).getByLabel('Name').fill('Grey tote');
    const dims = rows.nth(0).locator('.inch-wrap input');
    for (const [i, v] of ['15', '21 1/4', '12.5'].entries()) {
      await dims.nth(i).fill(v);
      await dims.nth(i).blur();
    }
    // the same code twice is caught, and a row can be taken out again
    await rows.nth(1).getByLabel('Code').fill('TOTE');
    await next(page).click();
    await expect(rows.nth(0).locator('.field-err')).toHaveText('Another size is also called TOTE');
    await setup(page).getByRole('button', { name: 'Delete TOTE' }).nth(1).click();
    await setup(page).getByRole('button', { name: 'Delete NEW3' }).click();
    await expect(rows).toHaveCount(1);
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

  test('AkroBins: twelve sizes, each still editable before the room is made; going back keeps what was typed', async ({ page }) => {
    await openFresh(page);
    await shelving(page, 'Steel garage shelving 48 × 24', '14', '24');
    await setup(page).getByRole('radio', { name: /^AkroBins/ }).check();
    const rows = setup(page).locator('.edit-table tbody tr');
    await expect(rows).toHaveCount(12);
    await expect(rows.nth(0).getByLabel('Code')).toHaveValue('210');
    await expect(rows.nth(0).getByLabel('Name')).toHaveValue('AkroBin 30210');
    const depth = rows.nth(0).locator('.inch-wrap input').nth(1);
    await expect(depth).toHaveValue('5.375');
    await depth.fill('5.5');
    await depth.blur();
    // another starting point and back, and back a step and forward: the edit is still there
    await setup(page).getByRole('radio', { name: /^ReadySpace/ }).check();
    await expect(rows).toHaveCount(7);
    await setup(page).getByRole('radio', { name: /^AkroBins/ }).check();
    await setup(page).getByRole('button', { name: 'Back' }).click();
    await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
    await expect(setup(page).getByRole('button', { name: 'Steel garage shelving 48 × 24' })).toHaveAttribute('aria-pressed', 'true');
    await next(page).click();
    await expect(depth).toHaveValue('5.5');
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
    await expect(page.locator('.layout-switch-name')).toHaveText('My storage room');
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
    await setup(page).getByRole('radio', { name: /^ReadySpace/ }).check();
    await next(page).click();
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(page.locator('.room-unit')).toHaveCount(4);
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
    await setup(page).getByRole('radio', { name: /^AkroBins/ }).check();
    await next(page).click();
    await expect(setup(page)).toContainText('This adds a new layout and opens it. “Demo storage room” stays as it is.');
    await setup(page).getByRole('button', { name: 'Create the layout' }).click();

    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('My storage room');
    await expect(toastText(page)).toHaveText(['Now editing "My storage room". "Demo storage room" is still there, under its name in the top bar.']);
    await expect(page.locator('.room-unit')).toHaveCount(1);
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'My storage room']);
      // the old one is exactly as it was
      expect(store.layouts[0]).toEqual(DEMO);
      expect(shape(store.layouts[1])).toEqual([[['TOP', 72, 24, 18, true], ['T3', 72, 24, 16, false], ['T2', 72, 24, 16, false], ['T1', 72, 24, 16, false]]]);
      expect(store.layouts[1].binTypes).toHaveLength(12);
      expect(store.activeId).toBe(store.layouts[1].id);
    }).toPass();

    // the developer's shortcut, there, also makes a new layout: with a name of its own
    await openSetup(page, 'Run setup again…');
    await setup(page).getByRole('button', { name: 'dev: load defaults' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('My storage room 2');
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'My storage room', 'My storage room 2']);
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
