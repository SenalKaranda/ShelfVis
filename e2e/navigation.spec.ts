/**
 * Which shelf is showing and what is selected after each kind of action.
 * This is the behaviour of src/app/navigation.ts as seen from the outside.
 */
import type { Page } from '@playwright/test';
import {
  centre, dialogs, dragTo, expect, expectShelf, gotoShelf, inspector, openWith, pxPerInch, SHELF, stageBins, test, toasts, trayCard,
} from './helpers';

const selectedLabel = (page: Page) => inspector(page).locator('.title-input');
/** The inspector is showing a bin, stack or item (it has a location code) rather than the shelf. */
const somethingSelected = (page: Page) => inspector(page).locator('.loc-code');
const bin = (page: Page, label: string) => stageBins(page).filter({ hasText: label });

test.beforeEach(({ page }) => openWith(page));

test('opening another shelf drops the selection, and coming back does not restore it', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  await bin(page, 'Mice').click();
  await expect(selectedLabel(page)).toHaveValue('Mice');

  await gotoShelf(page, SHELF.U2_T3);
  await expect(somethingSelected(page)).toHaveCount(0);
  await expect(inspector(page).locator('.eyebrow').first()).toHaveText('Unit 2 › Tier 3');

  await page.keyboard.press('ArrowUp'); // Unit 2 › Top
  await gotoShelf(page, SHELF.U1_T3);
  await expect(somethingSelected(page)).toHaveCount(0);
});

test('something selected in the holding area stays selected while you change shelf', async ({ page }) => {
  await page.locator('.hold-card', { hasText: 'Misc' }).click();
  await expect(selectedLabel(page)).toHaveValue('Misc');
  await gotoShelf(page, SHELF.U3_T2);
  await page.keyboard.press('ArrowDown');
  await expectShelf(page, 'Unit 3', 'T1');
  await expect(selectedLabel(page)).toHaveValue('Misc');
  await expect(page.locator('.hold-card', { hasText: 'Misc' })).toHaveAttribute('aria-pressed', 'true');
});

test('"Move to…" in the inspector follows the bin to its new shelf', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await bin(page, 'Paper').click();
  await inspector(page).getByRole('combobox', { name: 'Move to shelf' }).selectOption({ label: 'Unit 4 › T1 · Tier 1' });

  await expectShelf(page, 'Unit 4', 'T1');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(inspector(page).locator('.loc-code')).toHaveText('U4-T1-C1-L1');
  await expect(toasts(page)).toHaveText('Moved.');
});

test('"Holding" in the inspector keeps the view and the selection', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await bin(page, 'Paper').click();
  await inspector(page).getByRole('button', { name: 'Holding' }).click();
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(stageBins(page)).toHaveCount(2);
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(page.locator('.hold-card', { hasText: 'Paper' })).toHaveAttribute('aria-pressed', 'true');
});

test('a drop on the stage selects what was dropped; a drop on the room map selects nothing', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  const from = await centre(bin(page, 'Paper'));
  await dragTo(page, from, { x: from.x + 20 * (await pxPerInch(page)), y: from.y });
  await page.mouse.up();
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(inspector(page).locator('.loc-code')).toHaveText('U2-T3-C2-L1');

  await dragTo(page, await centre(bin(page, 'Paper')), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U4_T1)));
  await page.mouse.up();
  await expect(toasts(page)).toHaveText('Moved to Unit 4 › Tier 1.');
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(somethingSelected(page)).toHaveCount(0);
});

test('a drop on Holding selects it there', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await dragTo(page, await centre(bin(page, 'Paper')), await centre(page.locator('[data-hold-zone]')));
  await page.mouse.up();
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(inspector(page).locator('.loc-code')).toHaveText('HOLD-2-L1');
});

test('a drop on the stage after the room map sprang open lands on that shelf, selected', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await dragTo(page, await centre(bin(page, 'Paper')), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U2_T2)));
  await expectShelf(page, 'Unit 2', 'T2');
  // carry on to the middle of the shelf that just opened
  const stage = await centre(page.locator('.stage-host'));
  await page.mouse.move(stage.x, stage.y + 120, { steps: 8 });
  await expect(page.locator('.drag-ghost')).toHaveClass(/ok/);
  await page.mouse.up();

  await expectShelf(page, 'Unit 2', 'T2');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(selectedLabel(page)).toHaveValue('Paper');
});

test('holding over a room-map shelf until it opens, then dropping right there, selects the bin: it is in view', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await dragTo(page, await centre(bin(page, 'Paper')), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U2_T2)));
  await expectShelf(page, 'Unit 2', 'T2'); // the shelf under the pointer is now the current one
  await page.mouse.up();

  await expect(stageBins(page)).toHaveCount(1);
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(toasts(page)).toHaveCount(0); // "Moved to …" is only for things sent out of view
});

test('dragging a new bin from the tray onto the stage selects it and puts the cursor in its label', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  const stage = await centre(page.locator('.stage-host'));
  await dragTo(page, await centre(trayCard(page, 'MW')), { x: stage.x, y: stage.y + 120 });
  await page.mouse.up();
  await expect(stageBins(page)).toHaveCount(1);
  await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
  await expect(inspector(page).locator('.eyebrow').first()).toContainText('MW bin');
});

test('Duplicate selects the copy; Delete and Esc leave nothing selected', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await bin(page, 'Paper').click();
  await inspector(page).getByRole('button', { name: 'Duplicate' }).click();
  await expect(stageBins(page)).toHaveCount(4);
  await expect(inspector(page).locator('.loc-code')).toHaveText('U2-T3-C2-L2'); // the copy sits on top of the original
  await expect(toasts(page)).toHaveText('Duplicated.');

  await inspector(page).getByRole('button', { name: 'Delete' }).click();
  await expect(stageBins(page)).toHaveCount(3);
  await expect(somethingSelected(page)).toHaveCount(0);

  await bin(page, 'Paper').click();
  await expect(somethingSelected(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(somethingSelected(page)).toHaveCount(0);
});

test('undoing the change that created the selected bin clears the selection', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  await trayCard(page, 'L').click();
  await expect(stageBins(page)).toHaveCount(1);
  await expect(somethingSelected(page)).toHaveCount(1);
  await page.keyboard.press('Escape'); // leave the label field
  await page.keyboard.press('Control+z');
  await expect(stageBins(page)).toHaveCount(0);
  await expect(somethingSelected(page)).toHaveCount(0);
  await expectShelf(page, 'Unit 2', 'T2');
});

test('removing the shelf you are on falls back to the first shelf with something on it', async ({ page }) => {
  await gotoShelf(page, SHELF.U4_T2);
  await page.getByRole('button', { name: 'Setup' }).click();
  await page.getByRole('menuitem', { name: 'Rack & shelves' }).click();
  await dialogs(page).getByRole('button', { name: 'Remove Unit 4' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-mini-shelf]')).toHaveCount(12);
  await expectShelf(page, 'Unit 1', 'TOP');
});

test('switching to another layout clears the selection and opens that layout’s first shelf', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  await bin(page, 'Mice').click();
  await page.locator('.layout-switch').click();
  await dialogs(page).getByRole('button', { name: 'New blank layout' }).click();
  await dialogs(page).getByRole('button', { name: 'Done' }).click();

  await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
  await expect(somethingSelected(page)).toHaveCount(0);
  await expectShelf(page, 'Unit 1', 'T3');
  await expect(stageBins(page)).toHaveCount(0);
});

test('double-clicking a bin selects it and puts the cursor in its label', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  await bin(page, 'Headsets').dblclick();
  await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
  await expect(selectedLabel(page)).toHaveValue('Headsets');
});
