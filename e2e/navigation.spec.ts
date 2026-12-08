/**
 * Which shelf is showing and what is selected after each kind of action.
 * This is the behaviour of src/app/navigation.ts as seen from the outside.
 */
import type { Page } from '@playwright/test';
import {
  centre, dialogs, dragTo, expect, expectShelf, gotoShelf, inspector, openSetup, openShelfSettings, openWith, pxPerInch, SHELF, shelfSettings, stageBins, stageColumns, test, toastButton,
  toasts, toastText, topBar, addCard, expectSaved, savedLayout,
} from './helpers';

const selectedLabel = (page: Page) => inspector(page).locator('.title-input');
/** The inspector is showing a bin, stack or item (it has a location code). */
const somethingSelected = (page: Page) => inspector(page).locator('.loc-code');
const bin = (page: Page, label: string) => stageBins(page).filter({ hasText: label });

test.beforeEach(({ page }) => openWith(page));

test('opening another shelf drops the selection, and coming back does not restore it', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  await bin(page, 'Mice').click();
  await expect(selectedLabel(page)).toHaveValue('Mice');

  await gotoShelf(page, SHELF.U2_T3);
  await expect(somethingSelected(page)).toHaveCount(0);
  await expect(inspector(page)).toBeHidden();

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

test('"Move to…" in the inspector stays put and says where the bin went; "Go there" follows it', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await bin(page, 'Paper').click();
  await inspector(page).getByRole('combobox', { name: 'Move to shelf' }).selectOption({ label: 'Unit 4 › T1 · Tier 1' });

  // the same as dropping it on that shelf in the room map: the view does not move, nothing is selected
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(stageBins(page)).toHaveCount(2);
  await expect(somethingSelected(page)).toHaveCount(0);
  await expect(toastText(page)).toHaveText('Moved to Unit 4 › Tier 1');

  await toastButton(page, 'Go there').click();
  await expect(toasts(page)).toHaveCount(0);
  await expectShelf(page, 'Unit 4', 'T1');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(selectedLabel(page)).toHaveValue('Paper');
  await expect(inspector(page).locator('.loc-code')).toHaveText('U4-T1-C1-L1');
});

test('"Move to…" from the holding area onto the shelf in view just selects it there', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  await page.locator('.hold-card', { hasText: 'Misc' }).click();
  await inspector(page).getByRole('combobox', { name: 'Move to shelf' }).selectOption({ label: 'Unit 2 › T2 · Tier 2' });
  await expectShelf(page, 'Unit 2', 'T2');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(selectedLabel(page)).toHaveValue('Misc');
  await expect(toasts(page)).toHaveCount(0); // it is in view: nothing to announce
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
  await expect(toastText(page)).toHaveText('Moved to Unit 4 › Tier 1');
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(somethingSelected(page)).toHaveCount(0);

  await toastButton(page, 'Go there').click();
  await expectShelf(page, 'Unit 4', 'T1');
  await expect(selectedLabel(page)).toHaveValue('Paper');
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

test('dragging a new bin from its ADD card onto the stage selects it, with nothing focused; Enter puts the cursor in its label', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  const stage = await centre(page.locator('.stage-host'));
  await dragTo(page, await centre(addCard(page, 'MW')), { x: stage.x, y: stage.y + 120 });
  await page.mouse.up();
  await expect(stageBins(page)).toHaveCount(1);
  await expect(inspector(page).locator('.eyebrow').first()).toContainText('MW bin');
  const label = inspector(page).getByRole('textbox', { name: 'Label' });
  await expect(label).not.toBeFocused();
  await page.keyboard.press('Enter');
  await expect(label).toBeFocused();
});

test('straight after adding, the keys are the shelf’s: B pushes the new bin back, and its name is still empty', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  await addCard(page, 'MW').click();
  await expect(stageBins(page)).toHaveCount(1);
  await page.keyboard.press('b');
  await expect(inspector(page).locator('[data-depth-words]')).toHaveText('At the back');
  await expect(selectedLabel(page)).toHaveValue('');
  await expectSaved(page, (l) => expect(l.units[1].shelves[2].columns[0].z).toBeGreaterThan(0));
});

test('Enter names what is selected: a whole stack gives its top bin; a button reached with Tab keeps Enter for itself', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  // a whole stack: its top bin is selected and named
  await bin(page, 'Headsets').click({ modifiers: ['Shift'] });
  await expect(inspector(page).locator('.eyebrow').first()).toContainText('stack');
  await page.keyboard.press('Enter');
  await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
  await expect(inspector(page).locator('.loc-code')).toHaveText(/-L\d+$/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // a button that was clicked: Enter names, and does not press it again
  await bin(page, 'Headsets').click();
  const rotate = inspector(page).getByRole('button', { name: 'Rotate' });
  await rotate.click();
  const turned = async () => (await savedLayout(page)).units[0].shelves[1].columns.filter((c) => c.things.every((t) => t.turned)).length;
  await expect.poll(turned).toBe(1);
  await page.keyboard.press('Enter');
  await expect(selectedLabel(page)).toBeFocused();
  expect(await turned()).toBe(1);
  // reached with Tab, the button takes Enter: it is pressed, and the name is left alone
  await page.keyboard.press('Escape');
  await rotate.click();
  await expect.poll(turned).toBe(0);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(rotate).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(turned).toBe(1);
  await expect(selectedLabel(page)).not.toBeFocused();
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
  await expect(toastText(page).last()).toHaveText('Deleted 1 bin');

  await bin(page, 'Paper').click();
  await expect(somethingSelected(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(somethingSelected(page)).toHaveCount(0);
});

test('undoing the change that created the selected bin clears the selection', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  await addCard(page, 'L').click();
  await expect(stageBins(page)).toHaveCount(1);
  await expect(somethingSelected(page)).toHaveCount(1);
  await page.keyboard.press('Escape'); // leave the label field
  await page.keyboard.press('Control+z');
  await expect(stageBins(page)).toHaveCount(0);
  await expect(somethingSelected(page)).toHaveCount(0);
  await expectShelf(page, 'Unit 2', 'T2');
});

test('deleting says what went, and its Undo button brings it back', async ({ page }) => {
  await gotoShelf(page, SHELF.U1_T3);
  await expect(stageBins(page)).toHaveCount(17);
  await bin(page, 'Headsets').click({ modifiers: ['Shift'] }); // the whole stack of three
  await page.keyboard.press('Delete');
  await expect(stageBins(page)).toHaveCount(14);
  await expect(toastText(page)).toHaveText('Deleted 3 bins');

  await toastButton(page, 'Undo').click();
  await expect(stageBins(page)).toHaveCount(17);
  await expect(bin(page, 'Headsets')).toBeVisible();
  await expect(toasts(page)).toHaveCount(0); // it came back in plain sight: nothing more to say
  await expect(topBar(page).getByRole('button', { name: 'Redo' })).toBeEnabled();

  // one item; and the offer to undo goes away once something else changes, so it can never undo the wrong thing
  await gotoShelf(page, SHELF.U1_T2);
  await stageColumns(page).filter({ hasText: 'Work laptop' }).click();
  await inspector(page).getByRole('button', { name: 'Delete' }).click();
  await expect(toastText(page)).toHaveText('Deleted 1 item');
  await addCard(page, 'XS').click();
  await expect(toastButton(page, 'Undo')).toHaveCount(0);
});

test('"Clear to holding" can be taken back from its message', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  await openShelfSettings(page);
  await shelfSettings(page).getByRole('button', { name: 'Clear to holding' }).click();
  await expect(stageBins(page)).toHaveCount(0);
  await expect(page.locator('.hold-card')).toHaveCount(3);
  await expect(toastText(page)).toHaveText('Moved everything on Tier 3 to holding');
  await toastButton(page, 'Undo').click();
  await expect(stageBins(page)).toHaveCount(3);
  await expect(page.locator('.hold-card')).toHaveCount(1);
});

test('undo and redo go to the shelf the change was on, and say so', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T2);
  await addCard(page, 'L').click();
  await expect(stageBins(page)).toHaveCount(1);
  await page.keyboard.press('Escape'); // leave the label field

  // undo while looking at that shelf: the bin just goes, no message
  await page.keyboard.press('Control+z');
  await expect(stageBins(page)).toHaveCount(0);
  await expect(toasts(page)).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(toasts(page)).toHaveCount(0);

  // from another shelf: the view goes to where the change was
  await gotoShelf(page, SHELF.U1_T3);
  await bin(page, 'Mice').click();
  await page.keyboard.press('Control+z');
  await expectShelf(page, 'Unit 2', 'T2');
  await expect(stageBins(page)).toHaveCount(0);
  await expect(toastText(page)).toHaveText('Undone on Unit 2 › Tier 2');
  await expect(somethingSelected(page)).toHaveCount(0);

  await gotoShelf(page, SHELF.U4_T1);
  await topBar(page).getByRole('button', { name: 'Redo' }).click();
  await expectShelf(page, 'Unit 2', 'T2');
  await expect(stageBins(page)).toHaveCount(1);
  await expect(toastText(page).last()).toHaveText('Redone on Unit 2 › Tier 2');
});

test('undoing a change that is on no single shelf stays put and says what it was', async ({ page }) => {
  await gotoShelf(page, SHELF.U2_T3);
  // a bin sent to another shelf changed two shelves
  await bin(page, 'Paper').click();
  await inspector(page).getByRole('combobox', { name: 'Move to shelf' }).selectOption({ label: 'Unit 4 › T1 · Tier 1' });
  await expect(stageBins(page)).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(stageBins(page)).toHaveCount(3);
  await expectShelf(page, 'Unit 2', 'T3');
  await expect(toastText(page).last()).toHaveText('Undone: Unit 2 › Tier 3 and Unit 4 › Tier 1');
  // the offer to go to where the bin went is still up, though the bin is back: it opens the shelf, and that is all
  await toastButton(page, 'Go there').click();
  await expectShelf(page, 'Unit 4', 'T1');
  await expect(stageBins(page)).toHaveCount(0);
  await expect(somethingSelected(page)).toHaveCount(0);

  // a setting
  await openSetup(page, 'Placement rules');
  await dialogs(page).getByRole('radio', { name: /Position only/ }).check();
  await dialogs(page).getByRole('button', { name: 'Done' }).click();
  await topBar(page).getByRole('button', { name: 'Undo' }).click();
  await expectShelf(page, 'Unit 4', 'T1');
  await expect(toastText(page).last()).toHaveText('Undone: placement rules');
});

test('removing the shelf you are on falls back to the first shelf with something on it', async ({ page }) => {
  await gotoShelf(page, SHELF.U4_T2);
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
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
  await dialogs(page).getByRole('button', { name: 'New layout (same shelves)' }).click();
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
