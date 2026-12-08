import type { Page } from '@playwright/test';
import {
  dialogs, expect, expectSaved, gotoShelf, inspector, openSetup, openWith, savedLayout, SHELF, stageBins, test, addCard,
} from './helpers';
import type { Layout } from '../src/model/types';
import demoV1 from './fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import { binsOf, itemsOf, isItem } from '../src/model/rules';

const binId = (page: Page) => inspector(page).locator('.bin-id');
const locCode = (page: Page) => inspector(page).locator('.loc-code');
const holdCard = (page: Page) => page.locator('.hold-card');

/** Every ID stored in a layout, in reading order. */
const refs = (l: Layout) =>
  [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding].flatMap((c) => (isItem(c.things[0]) ? [itemsOf(c)[0].ref] : binsOf(c).map((b) => b.ref)));

async function find(page: Page, query: string) {
  await page.getByRole('searchbox', { name: 'Search bins and items' }).fill(query);
  return page.locator('.search-hit');
}

test.describe('permanent IDs', () => {
  test('a bin keeps its ID when it moves and after a reload; a deleted ID is never used again', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');
    await expect(locCode(page)).toHaveText('U1-T3-C1-L1');
    // the drawing shows it under the label
    await expect(stageBins(page).filter({ hasText: 'Network gear' })).toContainText('B-004');

    await inspector(page).getByRole('combobox', { name: 'Move to shelf' }).selectOption({ label: 'Unit 4 › T1 · Tier 1' });
    await gotoShelf(page, SHELF.U4_T1);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');
    await expect(locCode(page)).toHaveText('U4-T1-C1-L1');
    await expectSaved(page, (l) => expect(l.units[3].shelves[3].columns).toHaveLength(1));

    await page.reload();
    // found by its ID, typed the lazy way
    const hits = await find(page, 'b4');
    await expect(hits.first()).toContainText('Network gear');
    await expect(hits.first()).toContainText('B-004');
    await expect(hits.first()).toContainText('U4-T1-C1-L1');
    await hits.first().click();
    await expect(binId(page)).toHaveText('B-004');
    await expect(locCode(page)).toHaveText('U4-T1-C1-L1');

    // the demo has issued B-001…B-048: the next bin is B-049, and deleting it retires that ID
    await addCard(page, 'L').click();
    await expect(binId(page)).toHaveText('B-049');
    await inspector(page).getByRole('button', { name: 'Delete' }).click();
    await addCard(page, 'L').click();
    await expect(binId(page)).toHaveText('B-050');
    await inspector(page).getByRole('button', { name: 'Duplicate' }).click();
    await expect(binId(page)).toHaveText('B-051');
    await expectSaved(page, (l) => {
      expect(l.lastRef.bin).toBe(51);
      expect(refs(l)).not.toContain('B-049');
      expect(new Set(refs(l)).size).toBe(refs(l).length);
    });
  });

  test('"Position only" hides IDs everywhere without throwing them away', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');
    await expect(holdCard(page)).toContainText('B-048');
    await expect(page.locator('.stage-host')).toContainText('B-004');

    await openSetup(page, 'Placement rules');
    await expect(dialogs(page).getByRole('radio', { name: /ID \+ position/ })).toBeChecked();
    await dialogs(page).getByRole('radio', { name: /Position only/ }).check();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();

    await expect(binId(page)).toHaveCount(0);
    await expect(locCode(page)).toHaveText('U1-T3-C1-L1');
    await expect(inspector(page)).not.toContainText(/B-0\d\d/);
    await expect(page.locator('.stage-host')).not.toContainText(/B-0\d\d/);
    await expect(page.locator('.stage-host')).toContainText('Network gear');
    await expect(holdCard(page)).not.toContainText('B-048');
    await expect(holdCard(page)).toContainText('Misc');
    // search no longer looks at IDs, and does not show them
    await expect(await find(page, 'b-004')).toHaveCount(0);
    const hits = await find(page, 'network');
    await expect(hits.first()).toContainText('U1-T3-C1-L1');
    await expect(hits.first()).not.toContainText('B-004');
    await page.getByRole('searchbox', { name: 'Search bins and items' }).fill('');

    // exports: text, and the printed table
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    const text = page.getByRole('textbox', { name: 'Text export' });
    await expect(text).toHaveValue(/\[U1-T3-C1-L1\] "Network gear"/);
    await expect(text).not.toHaveValue(/B-0\d\d/);
    await page.getByRole('tab', { name: 'Picture / print' }).click();
    await page.evaluate(() => {
      window.print = () => {};
    });
    await page.getByRole('button', { name: 'Print / save as PDF' }).click();
    await expect(page.locator('.print-page').first().locator('.print-table thead th')).toHaveText(['Location', 'Type', 'Label', 'Contents / notes']);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.print-page')).toHaveCount(0);

    // still stored, and back as they were when the setting is switched on again
    await expectSaved(page, (l) => {
      expect(l.settings.codes).toBe('position');
      expect(refs(l)).toContain('B-004');
    });
    await page.reload();
    await openSetup(page, 'Placement rules');
    await dialogs(page).getByRole('radio', { name: /ID \+ position/ }).check();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');
  });

  test('a layout saved before IDs existed gets them when it is opened', async ({ page }) => {
    await openWith(page, demoV1 as unknown as Layout);
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');
    // its bin sizes moved out of it when it was opened, so it was saved again at once, in today's shape and with its IDs
    await expectSaved(page, (l) => {
      expect(l.version).toBe(5);
      expect(l.lastRef).toEqual({ bin: 48, item: 6 });
    });
    const opened = await savedLayout(page);
    // the IDs are the same on every load
    await page.reload();
    expect(await savedLayout(page)).toEqual(opened);
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).filter({ hasText: 'Network gear' }).click();
    await expect(binId(page)).toHaveText('B-004');

    await gotoShelf(page, SHELF.U3_T2);
    await addCard(page, 'L').click();
    await expect(binId(page)).toHaveText('B-049');
    await expectSaved(page, (l) => {
      expect(l.version).toBe(5);
      expect(l.lastRef).toEqual({ bin: 49, item: 6 });
      expect(l.settings.codes).toBe('id+position');
      expect(l.settings.gap).toBe(0.25); // an existing layout keeps its own rules
    });
  });
});
