/**
 * One test per bug that has already been fixed once, so it cannot quietly come back.
 */
import type { Page } from '@playwright/test';
import type { Layout } from '../src/model/types';
import {
  binCount, binRow, centre, DEMO, DEMO_BINS_TOTE, customNew, dialogs, dragTo, expect, expectSaved, expectShelf, depthStrip, gotoShelf, inspector, openEmpty, openSetup, openWith, pxPerInch,
  railSearch, savedLayout, SHELF, stageBins, stageColumns, STORE_KEY, test, addCard,
} from './helpers';
import { itemsOf, isItem, columnTurned } from '../src/model/rules';

const banner = (page: Page) => page.locator('.banner');
const STALE = 'This layout was changed in another tab. Reload to see the latest.';

/** Close a tab the way a person does: its "before unload" handlers run, and have finished when this returns. */
async function closeTab(page: Page) {
  await Promise.all([page.waitForEvent('close'), page.close({ runBeforeUnload: true })]);
}

async function addBin(page: Page, code: string) {
  const n = await stageBins(page).count();
  await addCard(page, code).click();
  await expect(stageBins(page)).toHaveCount(n + 1);
}

test.describe('two tabs on the same layout', () => {
  test('a tab that fell behind never overwrites the other tab’s work', async ({ page: tab1, context }) => {
    await openEmpty(tab1);
    await addBin(tab1, 'XL');
    await expectSaved(tab1, (l) => expect(binCount(l)).toBe(1));

    const tab2 = await context.newPage();
    await tab2.goto('/');
    await expect(stageBins(tab2)).toHaveCount(1);
    await expect(banner(tab2)).toHaveCount(0);

    // tab 1 carries on; tab 2 is now behind and says so
    await addBin(tab1, 'XL');
    await addBin(tab1, 'XL');
    await expectSaved(tab1, (l) => expect(binCount(l)).toBe(3));
    await expect(banner(tab2)).toHaveText(STALE + 'Reload');
    await expect(tab2.locator('.save-state')).toHaveText('Not saved');

    // an edit in the stale tab is not written, not even when it reloads or closes
    await addBin(tab2, 'S');
    await banner(tab2).getByRole('button', { name: 'Reload' }).click();
    await expect(stageBins(tab2)).toHaveCount(3);
    await expect(banner(tab2)).toHaveCount(0);
    expect(binCount(await savedLayout(tab1))).toBe(3);

    // tab 2 is current again: its edit saves, and now tab 1 is the stale one
    await addBin(tab2, 'L');
    await expectSaved(tab2, (l) => expect(binCount(l)).toBe(4));
    await expect(banner(tab1)).toHaveText(STALE + 'Reload');

    // closing the stale tab, untouched, changes nothing in storage
    await closeTab(tab1);
    expect(binCount(await savedLayout(tab2))).toBe(4);
  });

  test('a change this tab was never told about is still not overwritten', async ({ page }) => {
    await openEmpty(page);
    await addBin(page, 'XL');
    await expectSaved(page, (l) => expect(binCount(l)).toBe(1));
    // another tab's save, without the storage event reaching this one
    await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.layouts[0].name = 'Changed elsewhere';
      localStorage.setItem(key, JSON.stringify(s));
    }, STORE_KEY);

    await addBin(page, 'M');
    await expect(banner(page)).toHaveText(STALE + 'Reload');
    const saved = await savedLayout(page);
    expect(saved.name).toBe('Changed elsewhere');
    expect(binCount(saved)).toBe(1);
  });
});

test.describe('half-typed edits', () => {
  test.beforeEach(async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T2);
  });

  test('a contents chip still being typed goes to the bin it was typed for', async ({ page }) => {
    await stageBins(page).filter({ hasText: 'M2' }).click();
    await expect(inspector(page).locator('.title-input')).toHaveValue('M2');
    await inspector(page).getByRole('textbox', { name: 'Add contents' }).pressSequentially('Typed for M2');

    await stageBins(page).filter({ hasText: 'Springs' }).click();
    await expect(inspector(page).locator('.title-input')).toHaveValue('Springs');
    await expect(inspector(page).getByRole('textbox', { name: 'Add contents' })).toHaveValue('');
    await expect(inspector(page).locator('.chip-item')).toHaveCount(0);

    await stageBins(page).filter({ hasText: 'M2' }).click();
    await expect(inspector(page).locator('.chip-item')).toHaveText(['Typed for M2']);
  });

  test('a size still being typed goes to the item it was typed for', async ({ page }) => {
    const item = (label: string) => stageColumns(page).filter({ hasText: label });
    const width = inspector(page).locator('.dims input').first();

    await item('Work laptop').click();
    await expect(inspector(page).locator('.title-input')).toHaveValue('Work laptop');
    await width.fill('13');

    await item('Spare laptop').click();
    await expect(inspector(page).locator('.title-input')).toHaveValue('Spare laptop');
    await expect(width).toHaveValue('14');

    await item('Work laptop').click();
    await expect(width).toHaveValue('13');
  });
});

/** Where the lone "Paper" bin on Unit 2 › Tier 3 sits, in inches from the left. */
const paperX = (l: Layout) => l.units[1].shelves[1].columns[1].x;

test.describe('dragging', () => {
  test('moving a lone bin a little moves it (it does not "stack" on itself)', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U2_T3);
    expect(paperX(DEMO)).toBe(16.75);

    // 3 inches to the right: less than half the bin's 11" width
    const from = await centre(stageBins(page).filter({ hasText: 'Paper' }));
    await dragTo(page, from, { x: from.x + 3 * (await pxPerInch(page)), y: from.y });
    await expect(page.locator('.drag-ghost')).toHaveText(/19\.75″ from the left/);
    await page.mouse.up();

    await expectSaved(page, (l) => expect(paperX(l)).toBe(19.75));
    await expect(stageBins(page)).toHaveCount(3);
  });
});

test.describe('dialogs', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('Esc closes only the dialog on top', async ({ page }) => {
    // a size of one's own with a bin of it on a shelf: deleting the size is refused, in a dialog over the first
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await gotoShelf(page, SHELF.U3_T2);
    await addCard(page, 'TOTE').click();
    await page.keyboard.press('Escape');
    await openSetup(page, 'Bins');
    await dialogs(page).getByRole('button', { name: 'Delete TOTE' }).click();
    await expect(dialogs(page)).toHaveCount(2);
    await expect(dialogs(page).last()).toHaveAccessibleName('TOTE is in use');

    await page.keyboard.press('Escape');
    await expect(dialogs(page)).toHaveCount(1);
    await expect(dialogs(page)).toHaveAccessibleName('Bins');
    // nothing was deleted
    await expect(dialogs(page).getByRole('textbox', { name: 'Code' })).toHaveValue('TOTE');

    await page.keyboard.press('Escape');
    await expect(dialogs(page)).toHaveCount(0);
  });

  test('Esc in a size field that was changed puts the number back and keeps the dialog open', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    await openSetup(page, 'Bins');
    const width = binRow(page, 'Custom bins', 'TOTE').locator('.length-wrap input').first();
    await expect(width).toHaveValue('15');
    await width.fill('99');
    await width.press('Escape');
    await expect(width).toHaveValue('15');
    await expect(dialogs(page)).toHaveCount(1);
    await width.press('Escape');
    await expect(dialogs(page)).toHaveCount(0);
  });

  test('the custom-item form will not add an item while a size is unreadable', async ({ page }) => {
    await gotoShelf(page, SHELF.U3_T2);
    await customNew(page, 'Item');
    const form = dialogs(page);
    const width = form.locator('.dims input').first();
    const add = form.getByRole('button', { name: 'Add to Unit 3 › Tier 2' });

    await width.fill('abc');
    // the click that would submit is also what makes the field check itself
    await add.click({ force: true });
    await expect(form.locator('.field-err')).toHaveText('e.g. 14.75 or 14 3/4');
    await expect(add).toBeDisabled();
    await expect(form.getByRole('button', { name: 'Add to holding area' })).toBeDisabled();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(stageColumns(page)).toHaveCount(0);

    await width.fill('9 1/2');
    await width.press('Tab');
    await expect(add).toBeEnabled();
    await add.click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(stageColumns(page)).toHaveCount(1);
    await expectSaved(page, (l) => {
      const col = l.units[2].shelves[2].columns[0];
      expect(isItem(col.things[0]) && itemsOf(col)[0].w).toBe(9.5);
    });
  });

  test('number fields in Rack setup and Bins show their whole value', async ({ page }) => {
    await openWith(page, DEMO, undefined, DEMO_BINS_TOTE);
    /** Inputs whose text is wider than the box, or whose unit label sits outside it. */
    const clipped = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLInputElement>('[role=dialog] input:not([type=checkbox]):not([type=color])')]
          .filter((i) => {
            const unit = i.parentElement?.querySelector('.unit');
            const box = i.getBoundingClientRect();
            const u = unit?.getBoundingClientRect();
            return i.scrollWidth > i.clientWidth || (u && (u.left < box.left || u.right > box.right));
          })
          .map((i) => `${i.getAttribute('aria-label') ?? i.closest('label')?.textContent ?? ''} = "${i.value}" (${i.scrollWidth} > ${i.clientWidth})`),
      );

    for (const viewport of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);

      await openSetup(page, 'Rack & shelves');
      expect(await clipped(), `Rack setup at ${viewport.width}px`).toEqual([]);
      // the longest thing a tape measure gives you
      const shelfWidth = dialogs(page).locator('.unit-card').first().locator('tbody tr').nth(2).locator('.length-wrap input').first();
      await shelfWidth.fill('70.125');
      expect(await clipped(), `Rack setup at ${viewport.width}px, typing 70.125`).toEqual([]);
      await shelfWidth.press('Escape');
      await page.keyboard.press('Escape');
      await expect(dialogs(page)).toHaveCount(0);

      await openSetup(page, 'Bins');
      expect(await clipped(), `Bins at ${viewport.width}px`).toEqual([]);
      const row = binRow(page, 'Custom bins', 'TOTE').locator('.length-wrap input');
      for (const [field, text] of [[1, '14 3/4'], [3, '0.375']] as const) {
        await row.nth(field).fill(text);
        expect(await clipped(), `Bins at ${viewport.width}px, typing ${text}`).toEqual([]);
        await row.nth(field).press('Escape'); // put the old number back
      }
      await page.keyboard.press('Escape');
      await expect(dialogs(page)).toHaveCount(0);
    }
  });
});

test.describe('keyboard shortcuts', () => {
  test.beforeEach(async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T3);
  });

  test('do nothing while a menu is open', async ({ page }) => {
    await page.getByRole('button', { name: 'Setup', exact: true }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('v');
    await expect(page.getByRole('menu')).toBeVisible();
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(depthStrip(page)).toHaveCount(0);
  });

  test('work while a button has focus: a click on one leaves the keyboard with the shelf', async ({ page }) => {
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    // V and 0 from a button in the inspector, and from the zoom control
    await inspector(page).getByRole('button', { name: 'Duplicate' }).focus();
    await page.keyboard.press('v');
    await expect(depthStrip(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.zoom-val')).toHaveText('150%');
    await page.keyboard.press('0');
    await expect(page.locator('.zoom-val')).toHaveText('Fit');
    // the arrows too: a button does nothing with them itself
    await page.keyboard.press('ArrowDown');
    await expectShelf(page, 'Unit 1', 'T2');
    await page.keyboard.press('ArrowUp');
    await expectShelf(page, 'Unit 1', 'T3');

    // Delete means the selected bin, also right after a click on an inspector button
    await stageBins(page).filter({ hasText: 'Keyboards' }).click();
    await inspector(page).getByRole('button', { name: 'Rotate' }).focus();
    await page.keyboard.press('Delete');
    await expect(stageBins(page)).toHaveCount(16);
    await page.getByRole('button', { name: 'Next shelf' }).focus();
    await page.keyboard.press('Control+z');
    await expect(stageBins(page)).toHaveCount(17);
  });

  test('the arrow keys stay with a control that moves by them', async ({ page }) => {
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    const before = await savedLayout(page);
    // the in | cm switch is a radio group: its arrows change the unit, not the shelf
    await page.locator('.topbar input[type="radio"]').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expectShelf(page, 'Unit 1', 'T3');
    expect(await savedLayout(page)).toEqual(before);
  });

  test('R turns what is selected straight after a click on an inspector button, and is a letter in every kind of field', async ({ page }) => {
    const turned = async () => {
      const l = await savedLayout(page);
      return l.units[0].shelves[1].columns.filter((c) => columnTurned(c)).length;
    };
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    // the button is clicked, and keeps the focus: R still means the shelf
    await inspector(page).getByRole('button', { name: 'Rotate' }).click();
    await expect.poll(turned).toBe(1);
    await expect(inspector(page).getByRole('button', { name: 'Rotate' })).toBeFocused();
    await page.keyboard.press('r');
    await expect.poll(turned).toBe(0);
    await page.keyboard.press('r');
    await expect.poll(turned).toBe(1);
    // after a colour, a level of the stack, and the stage header's buttons too
    await inspector(page).locator('.levels .level').first().click();
    await page.keyboard.press('r');
    await expect.poll(turned).toBe(0);
    await page.getByRole('button', { name: 'Depth', exact: true }).click();
    await page.keyboard.press('r');
    await expect.poll(turned).toBe(1);

    // in a field, r is a letter: a text field, a number, a text area, a list to choose from, and both search boxes
    const fields = [
      inspector(page).getByRole('textbox', { name: 'Label' }),
      inspector(page).getByPlaceholder('Type an item, press Enter'),
      inspector(page).locator('textarea').first(),
      railSearch(page),
      page.getByRole('searchbox', { name: 'Search bins and items' }),
    ];
    for (const field of fields) {
      await field.click();
      await page.keyboard.type('r');
      await page.keyboard.type('R');
      await expect(field).toHaveValue(/rR$/);
    }
    await page.keyboard.press('Escape');
    await stageBins(page).filter({ hasText: 'Mice' }).click();
    const move = inspector(page).getByRole('combobox').first();
    await move.focus();
    await page.keyboard.press('r');
    await expect.poll(turned).toBe(1);
    expect(await turned()).toBe(1);
    // a size, in a dialog: a number field
    await page.keyboard.press('Escape');
    await openSetup(page, 'Rack & shelves');
    const width = dialogs(page).locator('.unit-card').first().locator('.length-wrap input').first();
    await width.click();
    await page.keyboard.type('r');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(dialogs(page)).toHaveCount(0);
    expect(await turned()).toBe(1);
  });

  test('typing in a field is just typing', async ({ page }) => {
    await stageBins(page).filter({ hasText: 'Mice' }).dblclick();
    const label = inspector(page).getByRole('textbox', { name: 'Label' });
    await expect(label).toBeFocused();
    await page.keyboard.type('valve 10 [v] -+');
    await expect(label).toHaveValue('valve 10 [v] -+');
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(depthStrip(page)).toHaveCount(0);
    await expect(page.locator('.zoom-val')).toHaveText('Fit');
  });
});

test.describe('problems', () => {
  test('every stack that no longer fits is counted, including identical ones', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T3);
    const header = await page.locator('.stage-head').boundingBox();
    await openSetup(page, 'Rack & shelves');
    // Unit 1 › Tier 3: 17" clear → 10". All seven stacks on it are 14–15" tall.
    const clearHeight = dialogs(page).locator('.unit-card').first().locator('tbody tr').nth(1).locator('.length-wrap input').nth(2);
    await expect(clearHeight).toHaveValue('17');
    await clearHeight.fill('10');
    await clearHeight.press('Enter');

    await expect(dialogs(page)).toHaveCount(2);
    await expect(dialogs(page).last()).toHaveAccessibleName('Changing shelf height creates 7 problems');
    await expect(dialogs(page).last().locator('.problems li')).toHaveCount(7);
    await dialogs(page).last().getByRole('button', { name: 'Apply anyway' }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialogs(page)).toHaveCount(0);

    await expect(page.locator('.stage-meta .chip-stat.bad')).toHaveText('7 problems');
    await expect(page.locator('.rail-head .pill-err')).toHaveText('7');
    await page.locator('.rail').getByRole('button', { name: 'Show all 7 (and 1 warning)' }).click();
    await expect(page.locator('.rail .problems li.error')).toHaveCount(7);
    // the header keeps its place and height when the count appears in it: the row never reflows
    expect(await page.locator('.stage-head').boundingBox()).toEqual(header);
  });
});

/** Load the page with the app's own script held back, so only index.html has run. */
async function loadWithoutApp(page: Page) {
  await page.route('**/assets/*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.locator('#root')).toBeEmpty();
}
const background = (page: Page) => page.locator('body').evaluate((b) => getComputedStyle(b).backgroundColor);
const brightness = (rgb: string) => rgb.match(/\d+/g)!.slice(0, 3).map(Number).reduce((a, b) => a + b, 0);

test.describe('theme', () => {
  test.describe('for someone whose system is dark', () => {
    test.use({ colorScheme: 'dark' });

    test('the page is dark before the app starts (no white flash)', async ({ page }) => {
      await loadWithoutApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      expect(brightness(await background(page))).toBeLessThan(150);
    });

    test('a saved "Light" choice wins over the system setting, also before the app starts', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('shelfvis.theme', 'light'));
      await loadWithoutApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      expect(brightness(await background(page))).toBeGreaterThan(600);
    });
  });
});
