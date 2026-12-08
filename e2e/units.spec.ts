import type { Locator, Page } from '@playwright/test';
import type { BackupFile } from '../src/model/backup';
import {
  addBinSize, addCard, customBins, depthToggle, dialogs, downloadFrom, expect, expectSaved, gotoShelf, inspector, openBackupTab, openFresh, openSetup, openShelfSettings, openWith, savedBins,
  savedLayout, savedStore, setup, SHELF, stageBins, test, toastText, VIEW_KEY,
} from './helpers';

const CM = 2.54;
/** The distance between the first two numbers on a ruler. */
const stepOf = (ns: number[]) => ns[1] - ns[0];
/** The in | cm switch in the top bar. */
const unitSwitch = (page: Page) => page.locator('.topbar').getByRole('radiogroup', { name: 'Units' });
const toCm = (page: Page) => unitSwitch(page).getByText('cm', { exact: true }).click();
const toIn = (page: Page) => unitSwitch(page).getByText('in', { exact: true }).click();
const savedUnits = (page: Page) => page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { units?: string }).units, VIEW_KEY);

/**
 * Everything under `root` that a person reads or has read out: the text (SVG labels and tooltips
 * included), and every aria-label, title and placeholder.
 */
const wording = (root: Locator): Promise<string> =>
  root.evaluateAll((els) =>
    els
      .flatMap((el) => [el.textContent ?? '', ...[el, ...el.querySelectorAll('*')].flatMap((n) => ['aria-label', 'title', 'placeholder'].map((a) => n.getAttribute(a) ?? ''))])
      .filter(Boolean)
      .join('\n'),
  );

/**
 * A size written in inches: 14.75″, 14.75", "16.5×14.75×7 in", "(in)", "inches".
 * Not "9 in the plan", "1 in holding" and the like, which are counts.
 */
const INCH_SIZE = /″|\d"|\binch|\(in\)|\d in\b(?! (?:the|holding|this|your|every|all|“|"))/;
async function expectNoInches(root: Locator, what: string) {
  await expect(root.first(), what).toBeVisible();
  const text = await wording(root);
  expect(text.length, `${what} has wording`).toBeGreaterThan(0);
  const found = text.split('\n').filter((line) => INCH_SIZE.test(line));
  expect(found, `${what} still has sizes in inches`).toEqual([]);
}

test.describe('the unit a first visit starts in', () => {
  test.describe('a browser set to German', () => {
    test.use({ locale: 'de-DE' });
    test('starts in centimetres, from the first field; the presets keep their names and say their size in cm', async ({ page }) => {
      await openFresh(page);
      const units = setup(page).getByRole('radiogroup', { name: 'Measure in' });
      await expect(units.getByRole('radio', { name: 'Centimetres' })).toBeChecked();
      await expect(setup(page).locator('.length-wrap .unit').first()).toHaveText('cm');
      // a preset: its name is its size in inches; the fields show centimetres
      await setup(page).getByRole('button', { name: 'Wire shelving 48 × 24 in (122 × 61 cm)' }).click();
      await expect(setup(page).getByLabel('Shelf width')).toHaveValue('121.9');
      await expect(setup(page).getByLabel('Shelf depth')).toHaveValue('61');
      // a bare number is centimetres; limits are said in centimetres
      await setup(page).getByLabel('Clear height between tiers').fill('400');
      await setup(page).getByLabel('Max stack height on top').fill('50');
      await setup(page).getByLabel('Shelf depth').click();
      await expect(setup(page).locator('.field-err')).toHaveText(['At most 300 cm']);
      await setup(page).getByLabel('Clear height between tiers').fill('40');
      await setup(page).getByLabel('Shelf depth').click();
      await expect(setup(page).locator('.unit-sketch')).toContainText('Tier 1 · 40 cm');
      await expect(setup(page).locator('.unit-sketch')).toContainText('121.9 cm wide × 61 cm deep');
      // leaving the preset's fields as they are shown did not turn 48 in into 121.9 cm
      await expect(setup(page).getByRole('button', { name: /^Wire shelving 48 × 24/ })).toHaveAttribute('aria-pressed', 'true');
      await setup(page).getByRole('button', { name: 'Next' }).click();
      await expect(setup(page).getByRole('region', { name: 'Your bins' })).toContainText('Outside sizes in centimetres');
      await setup(page).getByRole('button', { name: 'Skip for now' }).click();
      await expect(setup(page).locator('.summary-list')).toContainText('1 unit, 121.9 × 61 cm');
      await expect(setup(page).locator('.summary-list')).toContainText('3 tiers (40 cm clear), under an open top (up to 50 cm)');
      await setup(page).getByRole('button', { name: 'Create my room' }).click();
      await expect(setup(page)).toHaveCount(0);
      // what was stored is inches: the preset's own, and the typed centimetres exactly
      await expectSaved(page, (l) => {
        expect(l.units[0].shelves.map((s) => [s.w, s.d, s.h])).toEqual([[48, 24, 50 / CM], [48, 24, 40 / CM], [48, 24, 40 / CM], [48, 24, 40 / CM]]);
        expect(l.settings.snap).toBe(0.5 / CM);
      });
      await expect(unitSwitch(page).getByRole('radio', { name: 'Centimetres' })).toBeChecked();
      await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText(/^\s*121\.9 × 61 × (40|50) cm$/);
      await expect.poll(() => savedUnits(page)).toBe('cm');
    });

    test('a choice made here wins over the language, from then on', async ({ page }) => {
      await openFresh(page);
      await setup(page).getByRole('radiogroup', { name: 'Measure in' }).getByText('Inches').click();
      await expect(setup(page).locator('.length-wrap .unit').first()).toHaveText('in');
      await expect(setup(page).getByRole('button', { name: 'Wire shelving 48 × 24', exact: true })).toBeVisible();
      await expect.poll(() => savedUnits(page)).toBe('in');
      await page.reload();
      await expect(setup(page).getByRole('radio', { name: 'Inches' })).toBeChecked();
    });
  });

  test('a browser set to US English starts in inches; one set to British English in centimetres', async ({ page, browser }) => {
    await openFresh(page);
    await expect(setup(page).getByRole('radio', { name: 'Inches' })).toBeChecked();
    const uk = await browser.newContext({ locale: 'en-GB' });
    const other = await uk.newPage();
    await openFresh(other);
    await expect(setup(other).getByRole('radio', { name: 'Centimetres' })).toBeChecked();
    await uk.close();
  });
});

test.describe('switching to centimetres', () => {
  test('changes what is shown, is remembered, and changes nothing that is stored', async ({ page }) => {
    await openWith(page);
    const before = JSON.stringify(await savedStore(page));
    const binsBefore = JSON.stringify(await savedBins(page));
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('70 × 22 × 24 in');
    await toCm(page);
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('177.8 × 55.9 × 61 cm');
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveAccessibleName('Shelf settings: 177.8 by 55.9 by 61 centimetres');
    await expect(addCard(page, 'XL').locator('.bin-card-dims')).toHaveText('41.9×37.5×17.8');
    await expect(addCard(page, 'XL')).toHaveAccessibleName(/^Add XL bin \(ReadySpace\), 41\.9 by 37\.5 by 17\.8 centimetres\./);
    await expect.poll(() => savedUnits(page)).toBe('cm');
    // fields are drawn in centimetres; looking at them, and leaving them, writes nothing
    await openShelfSettings(page);
    const width = page.getByRole('dialog', { name: 'Shelf settings' }).getByLabel('Width');
    await expect(width).toHaveValue('177.8');
    await width.focus();
    await page.getByRole('dialog', { name: 'Shelf settings' }).getByLabel('Depth').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await openSetup(page, 'Bins');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    // back and forth a few times
    for (let i = 0; i < 3; i++) {
      await toIn(page);
      await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('70 × 22 × 24 in');
      await toCm(page);
    }
    await page.reload();
    await expect(unitSwitch(page).getByRole('radio', { name: 'Centimetres' })).toBeChecked();
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('177.8 × 55.9 × 61 cm');
    expect(JSON.stringify(await savedStore(page))).toBe(before);
    expect(JSON.stringify(await savedBins(page))).toBe(binsBefore);
  });

  test('the longest size on a card still fits the card', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    // 16.5 × 18 × 11 in: 41.9×45.7×27.9, three numbers of three digits and a decimal each
    await addBinSize(page, 'BIG', ['16.5 in', '18 in', '11 in']);
    for (const dims of [customBins(page).locator('.bin-card-dims'), addCard(page, '30270').locator('.bin-card-dims')]) {
      await expect(dims).toHaveText('41.9×45.7×27.9');
      expect(await dims.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.closest('.bin-card, .custom-bin')!.getBoundingClientRect().right)).toBe(true);
    }
  });

  test('no size is left in inches: rail, stage, depth strip, ruler, inspector, holding, dialogs and exports', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    await depthToggle(page).click();
    await expectNoInches(page.locator('.rail'), 'the rail');
    await expectNoInches(page.locator('.stage'), 'the stage, its header, the depth strip and holding');
    await expect(page.locator('.stage-host [data-ruler] text').last()).toHaveText(/^\d+ cm$/);
    await expect(page.locator('.stage-host [data-depth-strip]')).toContainText('55.9 cm deep');
    // a bin, then a stack, then a custom item in the inspector
    await stageBins(page).first().click();
    await expectNoInches(inspector(page), 'the inspector for a bin');
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expectNoInches(inspector(page), 'the inspector for a stack');
    await page.locator('.stage-host g[data-col-id]').filter({ hasText: 'Monitor' }).first().click();
    await expect(inspector(page).getByLabel('Width')).toHaveValue(/^\d+(\.\d)?$/);
    await expectNoInches(inspector(page), 'the inspector for an item');
    await page.keyboard.press('Escape');
    // a shelf that has problems says them in centimetres
    await openShelfSettings(page);
    await page.getByRole('dialog', { name: 'Shelf settings' }).getByLabel('Depth').fill('20');
    await page.keyboard.press('Enter');
    await expectNoInches(dialogs(page).last(), 'the question about a change that creates problems');
    await dialogs(page).last().getByRole('button', { name: /anyway/i }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.rail-problems .rail-title.err')).toBeVisible();
    await expectNoInches(page.locator('.rail'), 'the rail with problems listed');
    await expectNoInches(page.locator('.stage'), 'the stage with things too deep');
    // the dialogs
    await openShelfSettings(page);
    await expectNoInches(page.getByRole('dialog', { name: 'Shelf settings' }), 'shelf settings');
    await page.keyboard.press('Escape');
    for (const item of ['Bins', 'Rack & shelves', 'Placement rules'] as const) {
      await openSetup(page, item);
      await expectNoInches(dialogs(page), `Setup → ${item}`);
      await dialogs(page).getByRole('button', { name: 'Done' }).click();
    }
    await page.locator('.rail-custom').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Bin size/ }).click();
    await dialogs(page).getByLabel('Width').fill('abc');
    await dialogs(page).getByLabel('Depth').fill('99999');
    await dialogs(page).getByLabel('Height').click();
    await expect(dialogs(page).locator('.field-err')).toHaveText(['e.g. 37.5 or 375 mm', 'At most 5000 cm']);
    await expectNoInches(dialogs(page), 'the quick bin form');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('.rail-custom').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Item/ }).click();
    await expectNoInches(dialogs(page), 'the custom item form');
    await page.keyboard.press('Escape');
    // the exports: each says its unit
    await page.getByRole('button', { name: 'Export' }).click();
    const svg = await downloadFrom(page, () => page.getByRole('button', { name: 'Download SVG (scalable)' }).click());
    const svgText = [...svg.text.matchAll(/>([^<]+)</g)].map((m) => m[1]).join('\n');
    expect(svgText).toContain('sizes in centimetres');
    expect(svgText).toMatch(/177\.8 × 55\.9 × 61 cm/);
    expect(svgText.split('\n').filter((line) => INCH_SIZE.test(line))).toEqual([]);
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    const text = await page.getByRole('textbox', { name: 'Text export' }).inputValue();
    expect(text).toContain('All sizes in centimetres.');
    // labels are quoted in the text export; with them taken out, no inch mark is left
    expect(text.replace(/"[^"\n]*"/g, '').split('\n').filter((line) => INCH_SIZE.test(line))).toEqual([]);
    const csv = await downloadFrom(page, () => page.getByRole('button', { name: 'Download CSV (Excel / Sheets)' }).click());
    expect(csv.text.split(/\r?\n/)[0]).toContain('Width (cm),Depth (cm),Height (cm),From left (cm)');
    // the printed sheets (the text itself was read above: its quoted labels are not sizes)
    await page.getByRole('tab', { name: 'Picture / print' }).click();
    await expectNoInches(dialogs(page), 'the export dialog');
    await page.evaluate(() => (window.print = () => {}));
    await page.getByRole('button', { name: /^Print/ }).click();
    await expect(page.locator('.print-root h1').first()).toContainText('sizes in centimetres');
    const printed = await page.locator('.print-root').evaluate((el) => [...el.querySelectorAll('h1, th, td, text')].map((n) => n.textContent ?? '').join('\n'));
    expect(printed.split('\n').filter((line) => INCH_SIZE.test(line))).toEqual([]);
  });

  test('messages are in centimetres too: a refusal, and where a dragged thing would land', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    await gotoShelf(page, SHELF.U1_T2);
    // AkroBin 30270 is 27.9 cm tall; enough of them will not fit under a 43.2 cm tier
    await addCard(page, '30270').click();
    await addCard(page, '30270').click();
    await expect(toastText(page).filter({ hasText: /cm/ }).first()).toBeVisible();
    for (const t of await toastText(page).allTextContents()) expect(t).not.toMatch(INCH_SIZE);
  });
});

test.describe('typing sizes', () => {
  test('in centimetres a bare number is centimetres; a written unit wins; what is stored is exact and reads back as typed', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    await addBinSize(page, 'BOX', ['42', '300 mm', '10 in']);
    const box = async () => (await savedBins(page))!.mine.find((m) => m.code === 'BOX')!;
    await expect.poll(async () => (await savedBins(page))?.mine.length).toBe(1);
    expect([(await box()).w, (await box()).d, (await box()).h]).toEqual([42 / CM, 30 / CM, 10]);
    await expect(customBins(page).locator('.bin-card-dims')).toHaveText('42×30×25.4');
    // edited in Setup → Bins: touching a field and leaving it keeps the stored number
    await customBins(page).getByRole('button', { name: 'Edit bin size BOX' }).click();
    const row = dialogs(page).locator('tbody tr').filter({ has: page.locator('input[aria-label="Code"][value="BOX"]') });
    await expect(row.getByLabel('Width')).toHaveValue('42');
    await expect(row.getByLabel('Height')).toHaveValue('25.4');
    await row.getByLabel('Width').click();
    await row.getByLabel('Depth').click();
    await row.getByLabel('Height').click();
    await row.getByLabel('Stack overlap').click();
    await row.getByLabel('Depth').fill('37,5');
    await row.getByLabel('Height').click();
    await expect.poll(async () => (await box()).d).toBe(37.5 / CM);
    expect([(await box()).w, (await box()).h]).toEqual([42 / CM, 10]);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    // in inches the same size reads in inches, and leaving its fields still changes nothing
    await toIn(page);
    await expect(customBins(page).locator('.bin-card-dims')).toHaveText('16.535×14.764×10');
    await customBins(page).getByRole('button', { name: 'Edit bin size BOX' }).click();
    await expect(row.getByLabel('Width')).toHaveValue('16.535');
    await row.getByLabel('Width').click();
    await row.getByLabel('Depth').click();
    await row.getByLabel('Height').click();
    // and inches typed there are inches, with their fractions
    await row.getByLabel('Height').fill('10 3/4');
    await row.getByLabel('Width').click();
    await expect.poll(async () => (await box()).h).toBe(10.75);
    expect([(await box()).w, (await box()).d]).toEqual([42 / CM, 37.5 / CM]);
    // in inches a written metric unit wins as well
    await row.getByLabel('Height').fill('20 cm');
    await row.getByLabel('Width').click();
    await expect.poll(async () => (await box()).h).toBe(20 / CM);
    await expect(row.getByLabel('Height')).toHaveValue('7.874');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await toCm(page);
    await expect(customBins(page).locator('.bin-card-dims')).toHaveText('42×37.5×20');
  });

  test('snapping offers round centimetre steps, stored in inches; Shift + arrow moves one centimetre', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    await openSetup(page, 'Placement rules');
    const steps = dialogs(page).getByRole('group', { name: 'Common steps' });
    await expect(steps.getByRole('button')).toHaveText(['0.5 cm', '1 cm', '2 cm']);
    await steps.getByRole('button', { name: '1 cm' }).click();
    await expect(dialogs(page).getByLabel('Drag snapping')).toHaveValue('1');
    await expect(steps.getByRole('button', { name: '1 cm' })).toHaveAttribute('aria-pressed', 'true');
    await expectSaved(page, (l) => expect(l.settings.snap).toBe(1 / CM));
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await toIn(page);
    await openSetup(page, 'Placement rules');
    await expect(dialogs(page).getByRole('group', { name: 'Common steps' }).getByRole('button')).toHaveText(['0.125″', '0.25″', '0.5″', '1″']);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await toCm(page);
    // the last column of the shelf has room to its right
    const x = async () => (await savedLayout(page)).units[0].shelves[0].columns.map((c) => c.x).sort((a, b) => b - a)[0];
    const start = await x();
    await stageBins(page).last().click();
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(x).toBeCloseTo(start + 1 / CM, 5);
  });
});

test.describe('the ruler in centimetres', () => {
  test('counts in a readable step for the room there is, and a finer one when zoomed in', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    const labels = async () => (await page.locator('.stage-host [data-ruler] text').allTextContents()).map((t) => Number(/^(\d+)(?: cm)?$/.exec(t)![1]));
    const fit = await labels();
    expect(fit[0]).toBe(0);
    expect(fit.at(-1)).toBe(177); // the shelf is 177.8 cm wide
    expect([1, 2, 5, 10, 25, 50]).toContain(stepOf(fit));
    for (const n of fit.slice(0, -1)) expect(n % stepOf(fit)).toBe(0);
    // numbers never run into each other
    const boxes = await page.locator('.stage-host [data-ruler] text').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.right]));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i][0]).toBeGreaterThan(boxes[i - 1][1]);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => stepOf(await labels())).toBeLessThan(stepOf(fit));
    expect([1, 2, 5, 10, 25, 50]).toContain(stepOf(await labels()));
  });
});

test.describe('the unit and backups', () => {
  test('a full backup says which unit was shown; its sizes are inches all the same', async ({ page }) => {
    await openWith(page);
    await toCm(page);
    await openBackupTab(page);
    const file = await downloadFrom(page, () => dialogs(page).getByRole('button', { name: 'Download full backup' }).click());
    const backup = JSON.parse(file.text) as BackupFile;
    expect(backup.preferences.units).toBe('cm');
    expect(backup.layouts[0].units[0].shelves[0]).toMatchObject({ w: 70, d: 22, h: 24 });
  });
});
