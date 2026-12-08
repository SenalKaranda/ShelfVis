import type { Page } from '@playwright/test';
import { ALL_GROUPS, buildBackup, exportBackup, type BackupFile } from '../src/model/backup';
import { emptyBins } from '../src/model/bins';
import { defaultLayout } from '../src/model/defaults';
import { garageRoom } from '../src/model/testing';
import {
  addCard, backedUp, BACKUP_KEY, chooseFile, DEMO, DEMO_BINS, customNew, dialogs, downloadFrom, expect, LIBRARY_KEY, openBackupTab, openFresh, openWith, savedBins, savedStore, setup, stageBins, STORE_KEY, test, toastText,
} from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const MONITOR = { id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#475569' };
const LAPTOP = { id: 't-laptop', label: 'Work laptop', w: 14, d: 10, h: 1, color: '#2563eb' };
const garage = { ...garageRoom(), id: 'l-garage', updatedAt: '2026-11-20T09:00:00.000Z' };

const nudge = (page: Page) => page.getByRole('status', { name: 'Backup reminder' });
const pane = (page: Page) => dialogs(page).locator('.export-pane');
const importInput = (page: Page) => dialogs(page).getByLabel('File to import');
const stored = <T,>(page: Page, key: string): Promise<T> => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as T, key);
const savedBackupState = (page: Page) => stored<{ lastBackupAt: string | null; changes: boolean; snoozedUntil: string | null }>(page, BACKUP_KEY);
const libraryNames = (page: Page) => page.locator('.custom-name');

/** Open the demo room in a browser that also has these saved custom items. */
async function openWithLibrary(page: Page, library: object[], backup: object | null = backedUp(0)) {
  await openWith(page, DEMO, backup);
  await page.evaluate(([key, lib]) => localStorage.setItem(key, JSON.stringify(lib)), [LIBRARY_KEY, library] as const);
  await page.reload();
  await expect(libraryNames(page)).toHaveCount(library.length);
}

/** A full backup of another browser: the demo room and a garage (which was open), two saved items, dark theme. */
const OTHER = exportBackup(
  { activeId: garage.id, layouts: [DEMO, garage] },
  DEMO_BINS,
  [LAPTOP, MONITOR],
  { theme: 'dark', view: { shelfId: garage.units[1].shelves[2].id, depth: true }, add: ALL_GROUPS },
  new Date('2026-11-28T10:00:00Z'),
);

test.describe('the full backup', () => {
  test('Export says when the last backup was, and one button downloads everything', async ({ page }) => {
    await openWithLibrary(page, [MONITOR], null);
    await page.locator('.layout-switch').click();
    await dialogs(page).getByRole('button', { name: 'Duplicate current' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Depth', exact: true }).click();

    await openBackupTab(page);
    await expect(pane(page).locator('.last-backup')).toHaveText('Last backed up: never');
    await expect(pane(page)).toContainText('your 2 layouts, your bins (your own sizes and how many of each size you own), your 1 saved custom item and your preferences');
    // what the browser says about keeping the data, in plain words, with the Safari caveat
    await expect(pane(page).locator('.storage-note')).toContainText(/This browser (has agreed to keep ShelfVis data|may clear ShelfVis data when space runs low)\./);
    await expect(pane(page).locator('.storage-note')).toContainText('Safari can still delete it after 7 days without a visit. A backup file is the real protection.');

    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    expect(file.name).toMatch(/^shelfvis-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const backup = JSON.parse(file.text) as BackupFile;
    expect(backup.schema).toBe('shelfvis-backup');
    expect(backup.version).toBe(2);
    // the layouts have no bin sizes of their own: the file has the one registry they all use, and which groups Add shows
    expect(backup.bins).toEqual(DEMO_BINS);
    expect(backup.preferences).toMatchObject({ theme: 'dark', add: ALL_GROUPS });
    expect(Date.now() - Date.parse(backup.exportedAt)).toBeLessThan(60_000);
    expect(backup.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Demo storage room (copy)']);
    expect(backup.layouts[0]).toEqual(DEMO);
    expect(backup.activeId).toBe(backup.layouts[1].id);
    expect(backup.customLibrary).toEqual([MONITOR]);
    expect(backup.preferences.theme).toBe('dark');
    expect(backup.preferences.view.depth).toBe(true);
    expect(backup.preferences.view.shelfId).toBe(DEMO.units[0].shelves[0].id);
    // no one-time flags in it
    expect(file.text).not.toContain('hints');

    await expect(pane(page).locator('.last-backup')).toHaveText(/^Last backed up: today \([A-Z][a-z]{2} \d{1,2}\)$/);
    await expect(toastText(page).last()).toHaveText(`Backup downloaded: ${file.name}. Keep it somewhere safe.`);
    expect(await savedBackupState(page)).toMatchObject({ changes: false, snoozedUntil: null });

    // a single layout is still its own file, and does not count as a backup
    await page.evaluate(([key, state]) => localStorage.setItem(key, JSON.stringify(state)), [BACKUP_KEY, backedUp(3)] as const);
    await page.reload();
    await openBackupTab(page);
    await expect(pane(page).locator('.last-backup')).toHaveText(/^Last backed up: 3 days ago \([A-Z][a-z]{2} \d{1,2}\)$/);
    const before = await savedBackupState(page);
    const single = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download this layout (.json)' }).click());
    expect(single.name).toMatch(/\.shelfvis\.json$/);
    expect(JSON.parse(single.text).schema).toBe('shelfvis');
    expect(await savedBackupState(page)).toEqual(before);
    await expect(pane(page).locator('.last-backup')).toContainText('3 days ago');
  });

  test('round trip: export, wipe the browser, restore: everything is back', async ({ page }) => {
    await openWithLibrary(page, [MONITOR, LAPTOP]);
    await addCard(page, 'XL').click();
    await page.keyboard.press('Escape');
    await page.locator('.layout-switch').click();
    await dialogs(page).getByRole('button', { name: 'New layout (same shelves)' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await addCard(page, 'M').click();
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await expect(async () => expect((await savedStore(page)).layouts).toHaveLength(2)).toPass();
    await expect(stageBins(page)).toHaveCount(1);

    await openBackupTab(page);
    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    const before = await savedStore(page);
    const binsBefore = await savedBins(page);
    const libraryBefore = await stored<object[]>(page, LIBRARY_KEY);
    const shelf = await page.locator('.crumb-shelf .code-badge').textContent();

    // another browser, or this one after its data was cleared
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(setup(page)).toBeVisible();
    await chooseFile(setup(page).locator('input[type=file]'), file.name, file.text);
    await expect(setup(page).locator('.backup-layouts li')).toHaveCount(2);
    await setup(page).getByRole('button', { name: 'Restore this backup' }).click();

    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(stageBins(page)).toHaveCount(1);
    await expect(page.locator('.crumb-shelf .code-badge')).toHaveText(shelf!);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(libraryNames(page)).toHaveText(['Dell 27in monitor', 'Work laptop']);
    await expect(async () => expect(await savedStore(page)).toEqual(before)).toPass();
    expect(await stored(page, LIBRARY_KEY)).toEqual(libraryBefore);
    expect(await savedBins(page)).toEqual(binsBefore);
    expect(await stored(page, 'shelfvis.view')).toMatchObject({ depth: false });
  });
});

test.describe('importing a full backup', () => {
  test('the file is shown before anything happens; "Add to what I have" adds its layouts and merges its saved items', async ({ page }) => {
    await openWithLibrary(page, [LAPTOP]);
    await openBackupTab(page);
    await chooseFile(importInput(page), 'shelfvis-backup-2026-11-28.json', OTHER);

    const box = pane(page).locator('.import-backup');
    await expect(box.locator('.backup-contents-head')).toContainText('Full backup made');
    await expect(box.locator('.backup-contents-head')).toContainText('2 layouts');
    const rows = box.locator('.backup-layouts li');
    await expect(rows.nth(0)).toContainText(/^Demo storage room4 units · \d+ bins · \d+ items · changed /);
    await expect(rows.nth(1)).toHaveText('Garagewas open4 units · 0 bins · 0 items · changed Nov 20, 2026');
    await expect(box.locator('.backup-extras')).toHaveText('Custom bins: 0 · Saved custom items: 2 (1 not here yet) · Preferences (theme and view): included');
    // nothing has changed yet
    expect((await savedStore(page)).layouts).toHaveLength(1);
    expect(await stored<object[]>(page, LIBRARY_KEY)).toHaveLength(1);

    await box.getByRole('button', { name: 'Add to what I have' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText('Added 2 layouts and 1 saved item. Now showing "Garage".');
    await expect(page.locator('.layout-switch-name')).toHaveText('Garage');
    await expect(libraryNames(page)).toHaveText(['Work laptop', 'Dell 27in monitor']);
    // preferences are left alone
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Demo storage room (imported)', 'Garage']);
      // what was here is untouched, and every layout has an id of its own
      expect(store.layouts[0]).toEqual(DEMO);
      expect(new Set(store.layouts.map((l) => l.id)).size).toBe(3);
      expect(store.layouts.map((l) => l.id)).not.toContain('l-garage');
      expect({ ...store.layouts[1], id: DEMO.id, name: DEMO.name }).toEqual(DEMO);
      expect(store.activeId).toBe(store.layouts[2].id);
    }).toPass();

    // the same file again: the names say so, and no saved item is doubled
    await openBackupTab(page);
    await chooseFile(importInput(page), 'again.json', OTHER);
    await expect(pane(page).locator('.backup-extras')).toContainText('Saved custom items: 2 (all here already)');
    await pane(page).getByRole('button', { name: 'Add to what I have' }).click();
    await expect(toastText(page).last()).toHaveText('Added 2 layouts. Now showing "Garage (imported)".');
    await expect(async () => {
      expect((await savedStore(page)).layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Demo storage room (imported)', 'Garage', 'Demo storage room (imported 2)', 'Garage (imported)']);
    }).toPass();
    await expect(libraryNames(page)).toHaveCount(2);
  });

  test('"Replace everything" first downloads a backup of what is here, then swaps in the file', async ({ page }) => {
    const mine = { ...defaultLayout('Shed'), id: 'l-shed' };
    await openWith(page, mine, backedUp(20, true));
    await page.evaluate(([key, lib]) => localStorage.setItem(key, JSON.stringify(lib)), [LIBRARY_KEY, [LAPTOP]] as const);
    await page.reload();
    await addCard(page, 'XL').click();
    await expect(async () => expect((await savedStore(page)).layouts[0].lastRef.bin).toBe(1)).toPass();
    const before = await savedStore(page);

    await openBackupTab(page);
    await chooseFile(importInput(page), 'shelfvis-backup-2026-11-28.json', OTHER);
    await expect(pane(page)).toContainText('Replace everything first downloads a full backup of what is here now');
    const replace = pane(page).getByRole('button', { name: 'Replace everything' });
    await expect(replace).toHaveClass(/btn-danger/);

    // the download comes first: it holds everything that is about to be replaced
    const copy = await downloadFrom(page, () => replace.click());
    expect(copy.name).toMatch(/^shelfvis-before-import-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    const kept = JSON.parse(copy.text) as BackupFile;
    expect(kept.schema).toBe('shelfvis-backup');
    expect(kept.layouts).toEqual(before.layouts);
    expect(kept.activeId).toBe('l-shed');
    expect(kept.customLibrary).toEqual([LAPTOP]);
    expect(kept.preferences.theme).toBe('system');

    await expect(dialogs(page)).toHaveCount(0);
    await expect(toastText(page).last()).toHaveText(`Replaced everything with the backup (2 layouts). What was here before is in ${copy.name}.`);
    // layouts, saved items and preferences are the file's
    await expect(page.locator('.layout-switch-name')).toHaveText('Garage');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Depth', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.crumb-unit')).toHaveText('Unit 2');
    await expect(page.locator('.crumb-shelf .code-badge')).toHaveText('T2');
    await expect(libraryNames(page)).toHaveText(['Work laptop', 'Dell 27in monitor']);
    await expect(async () => {
      const store = await savedStore(page);
      expect(store).toEqual({ activeId: 'l-garage', layouts: [DEMO, garage] });
    }).toPass();
    expect(await stored(page, LIBRARY_KEY)).toEqual([LAPTOP, MONITOR]);
    // that download was a full backup: it is the last one, so the reminder (20 days, with changes) is gone
    await expect(nudge(page)).toHaveCount(0);
    expect(Date.now() - Date.parse((await savedBackupState(page)).lastBackupAt!)).toBeLessThan(60_000);

    // and it restores: the copy puts back what was here
    await openBackupTab(page);
    await chooseFile(importInput(page), copy.name, copy.text);
    await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Replace everything' }).click());
    await expect(page.locator('.layout-switch-name')).toHaveText('Shed');
    await expect(stageBins(page)).toHaveCount(1);
    await expect(libraryNames(page)).toHaveText(['Work laptop']);
    await expect(async () => expect(await savedStore(page)).toEqual(before)).toPass();
  });

  test('layouts that cannot be read are named, and the rest are imported only once that is accepted', async ({ page }) => {
    await openWith(page);
    const file = buildBackup({ activeId: garage.id, layouts: [garage] }, emptyBins(), [], { theme: 'light', view: { shelfId: null, depth: false }, add: ALL_GROUPS });
    const broken = { ...file, layouts: [{ ...defaultLayout('From the future'), version: 9 }, garage, { ...defaultLayout('No shelves'), units: 'none' }] };
    await openBackupTab(page);
    await chooseFile(importInput(page), 'partly-broken.json', JSON.stringify(broken));

    const box = pane(page).locator('.import-backup');
    await expect(box.locator('.backup-layouts li')).toHaveCount(1);
    await expect(box.locator('.warn-box')).toContainText('2 layouts in this file cannot be read and would be left out:');
    await expect(box.locator('.backup-invalid li')).toHaveText([
      /^From the future: This layout was saved by a newer version of ShelfVis/,
      'No shelves: Missing shelving units.',
    ]);
    const add = box.getByRole('button', { name: 'Add to what I have' });
    const replace = box.getByRole('button', { name: 'Replace everything' });
    await expect(add).toBeDisabled();
    await expect(replace).toBeDisabled();
    await box.getByText('Import the other 1 layout without them').click();
    await expect(replace).toBeEnabled();
    await add.click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Garage');
    await expect(async () => expect((await savedStore(page)).layouts.map((l) => l.name)).toEqual(['Demo storage room', 'Garage'])).toPass();
  });

  test('a file that is broken, or not a ShelfVis file, changes nothing and says why', async ({ page }) => {
    await openWith(page);
    const before = await page.evaluate((key) => localStorage.getItem(key), STORE_KEY);
    await openBackupTab(page);
    const says = pane(page).locator('.err-box');
    await chooseFile(importInput(page), 'broken.json', OTHER.slice(0, 4000));
    await expect(says).toHaveText('This file is not valid JSON.');
    await chooseFile(importInput(page), 'other.json', '{"schema":"something-else"}');
    await expect(says).toHaveText('This is not a ShelfVis file: it is neither a full backup nor a layout.');
    await chooseFile(importInput(page), 'newer.json', JSON.stringify({ ...JSON.parse(OTHER), version: 3 }));
    await expect(says).toContainText('This backup was made by a newer version of ShelfVis (backup version 3; this one reads up to version 2).');
    await chooseFile(importInput(page), 'hollow.json', JSON.stringify({ ...JSON.parse(OTHER), layouts: [{ schema: 'shelfvis', version: 2, name: 'Hollow' }] }));
    await expect(says).toHaveText('None of the layout in this backup can be read: "Hollow" (Missing shelving units).');
    await expect(pane(page).getByRole('button', { name: /Replace|Add to what/ })).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), STORE_KEY)).toBe(before);

    // single-layout files, old and new, still import the way they did
    await importInput(page).setInputFiles('e2e/fixtures/demo-v1.shelfvis.json');
    await expect(says).toHaveCount(0);
    await expect(pane(page).locator('.import-ok')).toContainText('Ready to import Demo storage room: 4 units');
    await pane(page).getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(toastText(page).last()).toHaveText('Imported "Demo storage room" as a new layout.');
  });
});

test.describe('the backup reminder', () => {
  test('appears for an old backup with changes since; one click backs up and it is gone', async ({ page }) => {
    await openWith(page, DEMO, backedUp(9, true));
    await expect(nudge(page)).toBeVisible();
    await expect(nudge(page)).toContainText('Last backup 9 days ago');
    // it sits in the top bar beside Export: over nothing, and it moves nothing on the shelf
    const pill = (await nudge(page).boundingBox())!;
    const exportButton = (await page.getByRole('button', { name: 'Export' }).boundingBox())!;
    expect(pill.y + pill.height).toBeLessThanOrEqual(52);
    expect(pill.x + pill.width).toBeLessThanOrEqual(exportButton.x);
    const stage = await page.locator('.stage-host').boundingBox();

    const file = await downloadFrom(page, () => nudge(page).getByRole('button', { name: 'Download backup' }).click());
    expect(file.name).toMatch(/^shelfvis-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect((JSON.parse(file.text) as BackupFile).layouts).toEqual([DEMO]);
    await expect(nudge(page)).toHaveCount(0);
    expect(await page.locator('.stage-host').boundingBox()).toEqual(stage);
    expect(await savedBackupState(page)).toMatchObject({ changes: false, snoozedUntil: null });
    await page.reload();
    await expect(page.locator('.app')).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);
  });

  test('says "No backup yet" when there has never been one', async ({ page }) => {
    await openWith(page, DEMO, { lastBackupAt: null, changes: true, snoozedUntil: null });
    await expect(nudge(page)).toContainText('No backup yet');
    // someone whose data is from before the reminder existed: none of it is in a backup
    await openWith(page, DEMO, null);
    await expect(nudge(page)).toContainText('No backup yet');
  });

  test('stays away while the backup is recent or nothing has changed, and comes when a change is saved', async ({ page }) => {
    await openWith(page, DEMO, backedUp(6, true));
    await expect(page.locator('.app')).toBeVisible();
    await expect(nudge(page)).toHaveCount(0);

    await openWith(page, DEMO, backedUp(30));
    await expect(nudge(page)).toHaveCount(0);
    // looking around is not a change: another shelf, the depth strip, the theme
    await page.locator('[data-mini-shelf]').nth(5).click();
    await page.getByRole('button', { name: 'Depth', exact: true }).click();
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await page.waitForTimeout(600);
    await expect(nudge(page)).toHaveCount(0);
    expect((await savedBackupState(page)).changes).toBe(false);
    // a bin is: once it is saved, the 30-day-old backup no longer has everything
    await addCard(page, 'XS').click();
    await expect(nudge(page)).toContainText('Last backup 30 days ago');
    expect((await savedBackupState(page)).changes).toBe(true);
  });

  test('a saved custom item is a change too', async ({ page }) => {
    await openWith(page, DEMO, backedUp(12));
    await expect(nudge(page)).toHaveCount(0);
    await customNew(page, 'Item');
    await dialogs(page).getByLabel('Label').fill('Toolbox');
    await dialogs(page).getByRole('button', { name: 'Add to holding area' }).click();
    await expect(nudge(page)).toContainText('Last backup 12 days ago');
  });

  test('dismissing it snoozes it for three days, or until the next backup', async ({ page }) => {
    await openWith(page, DEMO, backedUp(9, true));
    await nudge(page).getByRole('button', { name: 'Remind me later' }).click();
    await expect(nudge(page)).toHaveCount(0);
    const until = Date.parse((await savedBackupState(page)).snoozedUntil!);
    expect(Math.abs(until - (Date.now() + 3 * DAY))).toBeLessThan(60_000);
    // still quiet on the next visit, and after another change
    await page.reload();
    await addCard(page, 'XS').click();
    await expect(stageBins(page)).not.toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(nudge(page)).toHaveCount(0);

    // three days on, it is back
    await page.evaluate(([key, state]) => localStorage.setItem(key, JSON.stringify(state)), [BACKUP_KEY, { ...backedUp(12, true), snoozedUntil: new Date(Date.now() - 1000).toISOString() }] as const);
    await page.reload();
    await expect(nudge(page)).toContainText('Last backup 12 days ago');
    // a backup ends a snooze as well
    await nudge(page).getByRole('button', { name: 'Remind me later' }).click();
    await openBackupTab(page);
    await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    expect(await savedBackupState(page)).toMatchObject({ changes: false, snoozedUntil: null });
  });

  test('is not shown in the visit in which the setup was completed; on the next visit it is', async ({ page }) => {
    await openFresh(page);
    // through the real setup: a preset, the two heights, no bins of one's own, the default name
    await setup(page).getByRole('button', { name: 'Wire shelving 48 × 24' }).click();
    await setup(page).getByLabel('Clear height between tiers').fill('15');
    await setup(page).getByLabel('Max stack height on top').fill('20');
    await setup(page).getByRole('button', { name: 'Next' }).click();
    await setup(page).getByRole('button', { name: 'Skip for now' }).click();
    await setup(page).getByRole('button', { name: 'Create my room' }).click();
    await expect(setup(page)).toHaveCount(0);
    await addCard(page, 'XL').click();
    await expect(async () => expect((await savedBackupState(page)).changes).toBe(true)).toPass();
    await expect(nudge(page)).toHaveCount(0);
    await page.reload();
    await expect(nudge(page)).toContainText('No backup yet');
  });
});

test.describe('saved custom items that cannot be written', () => {
  test('are reported the way a layout that cannot be saved is', async ({ page }) => {
    await openWith(page);
    await expect(page.locator('.save-state')).toHaveText('Saved');
    // browser storage refuses the Custom library from now on (it is full, say)
    await page.evaluate((key) => {
      const write = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (k: string, v: string) => void;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === key) throw new DOMException('full', 'QuotaExceededError');
        Reflect.apply(write, this, [k, v]);
      };
    }, LIBRARY_KEY);
    await customNew(page, 'Item');
    await dialogs(page).getByLabel('Label').fill('Toolbox');
    await dialogs(page).getByRole('button', { name: 'Add to holding area' }).click();
    await expect(page.locator('.banner')).toHaveText('Your saved custom items could not be written to browser storage, so the latest change to them is not saved. Download a backup to keep it.');
    await expect(page.locator('.save-state')).toHaveText('Not saved');
    expect(await stored(page, LIBRARY_KEY)).toBeNull();
    // the item is still in the list for now, and a full backup has it
    await expect(libraryNames(page)).toHaveText(['Toolbox']);
    await openBackupTab(page);
    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    expect((JSON.parse(file.text) as BackupFile).customLibrary.map((e) => e.label)).toEqual(['Toolbox']);
  });
});
