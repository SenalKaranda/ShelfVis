import type { Page } from '@playwright/test';
import { binTypes, emptyBins, type BinRegistry, type MyBin } from '../src/model/bins';
import { defaultLayout } from '../src/model/defaults';
import { addBin } from '../src/model/ops';
import { bare, sized } from '../src/model/sized';
import type { Layout, SizedLayout, Column } from '../src/model/types';
import demoFile from './fixtures/demo.shelfvis.json' with { type: 'json' };
import {
  addCard, addCards, addFilter, addGroup, binRow, binsSection, centre, chooseFile, customBins, DEMO, DEMO_BINS, DEMO_FILE, DEMO_V3, depthStrip, depthToggle, dialogs, downloadFrom,
  dragTo, expect, expectSaved, inspector, openBackupTab, openEmpty, openFresh, openSetup, openWith, savedBins, savedLayout, savedStore, setup, stageBins, stageColumns, test,
  toastText, VIEW_KEY,
} from './helpers';
import { binsOf, itemsOf, isBin, isItem, columnTurned } from '../src/model/rules';
import { inColumn, isStack } from '../src/model/testing';

const TOTE: MyBin = { id: 'mb-tote', code: 'TOTE', name: 'Grey tote', w: 15, d: 11, h: 6, overlap: 0.5, color: '#475569' };

/** The stacks on Unit 1 › Tier 3 (the shelf a new room opens on), left to right. */
const stacks = (l: Layout): Column[] => l.units[0].shelves[1].columns.filter((c): c is Column => isBin(c.things[0])).sort((a, b) => a.x - b.x);
const sizes = (l: Layout) => stacks(l).map((c) => binsOf(c).map((b) => b.typeId));
const checklist = (page: Page) => page.getByRole('group', { name: 'Bins shown under Add' });
const problems = (page: Page) => page.locator('.rail-problems .problems li.error');
const pane = (page: Page) => dialogs(page).locator('.export-pane');
const importInput = (page: Page) => dialogs(page).getByLabel('File to import');
const savedView = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}') as { add?: Record<string, boolean>; collapsed?: string[] }, VIEW_KEY);

/** Add a bin of this size to the shelf in view (on the selected stack if it may go there), and leave its label. */
async function place(page: Page, code: string) {
  await addCard(page, code).click();
  await expect(inspector(page)).toContainText(`${code} bin`);
  await page.keyboard.press('Escape');
}

/** An empty room (one unit, 70 × 22) with something already on Unit 1 › Tier 3. */
/**
 * A layout with one bare shelf (Unit 1 › Tier 3) built up by `build`. `freeStack: false` switches off
 * "smaller things on larger ones", for the tests of the lid rules: with it on, boxes of one footprint
 * stand on each other whatever their lids.
 */
function roomWith(build: (l: SizedLayout, shelf: string) => SizedLayout, opts: { stacking?: 'identical' | 'lid'; freeStack?: boolean; depth?: number; bins?: BinRegistry } = {}): Layout {
  let l = sized({ ...defaultLayout('Garage'), id: 'l-garage' }, binTypes(opts.bins ?? emptyBins()));
  if (opts.stacking) l.settings.stacking = opts.stacking;
  if (opts.freeStack !== undefined) l.settings.freeStack = opts.freeStack;
  if (opts.depth) l.units[0].shelves[1].d = opts.depth;
  l = build(l, l.units[0].shelves[1].id);
  return bare(l);
}
const add = (l: SizedLayout, shelf: string, typeId: string, onto?: string | null, turned = false): SizedLayout => {
  const r = addBin(l, typeId, shelf, onto, turned);
  if (!r.ok) throw new Error(r.reason);
  return r.layout;
};
const first = (l: SizedLayout) => l.units[0].shelves[1].columns[0].id;

/** Where to press on a card under ADD, brought into view first: the list of cards scrolls. */
async function cardCentre(page: Page, code: string) {
  await addCard(page, code).scrollIntoViewIfNeeded();
  return centre(addCard(page, code));
}

async function setStacking(page: Page, rule: 'Stack only identical bins' | 'Also stack boxes that share a lid') {
  await openSetup(page, 'Placement rules');
  // (a click, not a check: going back to identical bins is asked about before it takes effect)
  await dialogs(page).getByRole('radio', { name: new RegExp(`^${rule}`) }).click();
}

test.describe('the two lines of lidded boxes under ADD', () => {
  test('a first-time visitor sees every line: SAMLA with its eight sizes, Sterilite with a small heading per series', async ({ page }) => {
    await openEmpty(page);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
    await expect(addFilter(page)).toHaveText('ReadySpace, AkroBins, IKEA SAMLA, Sterilite');
    await addFilter(page).click();
    await expect(checklist(page).locator('label')).toHaveText(['ReadySpace (7)', 'AkroBins (12)', 'IKEA SAMLA (8)', 'Sterilite (16)']);
    for (const box of await checklist(page).getByRole('checkbox').all()) await expect(box).toBeChecked();
    await page.keyboard.press('Escape');

    const samla = addGroup(page, 'IKEA SAMLA');
    await expect(samla.locator('.bin-card-code')).toHaveText(['S1L', 'S5L', 'S11L', 'S22L', 'S45L', 'S65L', 'S55L', 'S130L']);
    await expect(samla.locator('.add-series-title')).toHaveCount(0);
    const sterilite = addGroup(page, 'Sterilite');
    await expect(sterilite.locator('.add-series-title')).toHaveText(['Storage Box', 'ClearView Latch', 'Gasket Box']);
    await expect(sterilite.getByRole('group', { name: 'Sterilite Storage Box' }).locator('.bin-card-code')).toHaveText(['4242', '4243', '4244', '4246', '4260', '4248', '4265']);
    await expect(sterilite.getByRole('group', { name: 'Sterilite ClearView Latch' }).locator('.bin-card-code')).toHaveText(['1751', '1753', '1763', '1755', '1757']);
    await expect(sterilite.getByRole('group', { name: 'Sterilite Gasket Box' }).locator('.bin-card-code')).toHaveText(['3932', '3933', '3934', '3938']);
    await expect(addCards(page)).toHaveCount(43);
    // a long size is whole on its card, on two lines if it must be
    const long = addCard(page, '4246').locator('.bin-card-dims');
    await expect(long).toHaveText('23.125×16.625×5.875');
    expect(await long.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.closest('.bin-card')!.getBoundingClientRect().right)).toBe(true);

    // a box of each line goes on the shelf like any bin, is drawn with its lid, and is counted on its card
    await place(page, 'S22L');
    await expect(inspector(page)).toContainText('S22L bin · IKEA SAMLA · 15.5×11.25×11.5 in');
    await place(page, '4243');
    await expect(inspector(page)).toContainText('4243 bin · Sterilite · 16.5×11.25×5.375 in');
    await expect(stageBins(page)).toHaveCount(2);
    await expect(page.locator('.stage-host [data-lid]')).toHaveCount(2);
    await expect(addCard(page, 'S22L').locator('.bin-card-n')).toHaveText('1');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['samla-22l'], ['sterilite-4243']]));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  test('someone who had unticked a line gets the new lines unticked; someone who had both ticked gets them shown', async ({ page }) => {
    await openWith(page);
    // a choice made before the new lines existed: only ReadySpace
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ shelfId: null, depth: false, add: { readyspace: true, akrobins: false } })), VIEW_KEY);
    await page.reload();
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(addFilter(page)).toHaveText('ReadySpace');
    await addFilter(page).click();
    await expect(checklist(page).getByRole('checkbox', { name: 'IKEA SAMLA (8)' })).not.toBeChecked();
    await expect(checklist(page).getByRole('checkbox', { name: 'Sterilite (16)' })).not.toBeChecked();
    // ticking one is all it takes
    await checklist(page).getByRole('checkbox', { name: 'IKEA SAMLA (8)' }).check();
    await page.keyboard.press('Escape');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'IKEA SAMLA']);
    await expect(addGroup(page, 'IKEA SAMLA').locator('.bin-card')).toHaveCount(8);
    await expect(async () => expect((await savedView(page)).add).toEqual({ readyspace: true, akrobins: false, samla: true, sterilite: false })).toPass();

    // both lines ticked, as the app saved it for everyone who never opened the list: nothing was ever unticked, so everything shows
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ shelfId: null, depth: false, add: { readyspace: true, akrobins: true } })), VIEW_KEY);
    await page.reload();
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
  });

  test('a heading folds its cards away; that is remembered, and travels in the backup with the checklist', async ({ page }) => {
    await openWith(page);
    const heading = (name: string) => addGroup(page, name).getByRole('button', { name: new RegExp(`^${name}`) });
    await expect(heading('Sterilite')).toHaveAttribute('aria-expanded', 'true');
    await heading('Sterilite').click();
    await expect(heading('Sterilite')).toHaveAttribute('aria-expanded', 'false');
    await expect(addGroup(page, 'Sterilite').locator('.bin-card')).toHaveCount(0);
    await expect(addGroup(page, 'Sterilite').locator('.add-group-count')).toHaveText('16 sizes');
    await expect(addCards(page)).toHaveCount(27);
    await heading('AkroBins').click();
    await expect(addCards(page)).toHaveCount(15);
    // the line is still ticked: folding is not hiding
    await expect(addFilter(page)).toHaveText('ReadySpace, AkroBins, IKEA SAMLA, Sterilite');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
    await expect(async () => expect((await savedView(page)).collapsed).toEqual(['akrobins', 'sterilite'])).toPass();

    await page.reload();
    await expect(heading('Sterilite')).toHaveAttribute('aria-expanded', 'false');
    await expect(heading('AkroBins')).toHaveAttribute('aria-expanded', 'false');
    await expect(heading('IKEA SAMLA')).toHaveAttribute('aria-expanded', 'true');
    await expect(addCards(page)).toHaveCount(15);

    // in the backup, beside the checklist
    await openBackupTab(page);
    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download full backup' }).click());
    const backup = JSON.parse(file.text) as { version: number; preferences: { add: Record<string, boolean>; collapsed: string[] } };
    expect(backup.version).toBe(5);
    expect(backup.preferences.collapsed).toEqual(['akrobins', 'sterilite']);
    expect(backup.preferences.add).toEqual({ readyspace: true, akrobins: true, samla: true, sterilite: true });
    await page.keyboard.press('Escape');

    // unfold everything, then put the backup back: the headings are folded as the file says
    await heading('Sterilite').click();
    await heading('AkroBins').click();
    await expect(addCards(page)).toHaveCount(43);
    await openBackupTab(page);
    await chooseFile(importInput(page), file.name, file.text);
    await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Replace everything' }).click());
    await expect(toastText(page).last()).toContainText('Replaced everything with the backup');
    await expect(heading('Sterilite')).toHaveAttribute('aria-expanded', 'false');
    await expect(addCards(page)).toHaveCount(15);
    // a folded line opens again with a click, with what the plan uses of it said on the heading meanwhile
    await heading('AkroBins').click();
    await expect(addGroup(page, 'AkroBins').locator('.bin-card')).toHaveCount(12);
  });

  test('in centimetres nothing about the new lines is left in inches', async ({ page }) => {
    await openWith(page, roomWith((l, shelf) => add(add(l, shelf, 'samla-22l', null, true), shelf, 'sterilite-4243')));
    await page.locator('.unit-switch').getByText('cm', { exact: true }).click();
    await expect(addCard(page, 'S22L').locator('.bin-card-dims')).toHaveText('39.4×28.6×29.2');
    await expect(addCard(page, '4246').locator('.bin-card-dims')).toHaveText('58.7×42.2×14.9');
    const inches = /″|\d"|\binch|\d in\b(?! (?:the|holding|this|your|every|all))/;
    const wording = (sel: string) => page.locator(sel).evaluateAll((els) => els.flatMap((el) => [el.textContent ?? '', ...[el, ...el.querySelectorAll('*')].flatMap((n) => ['aria-label', 'title'].map((a) => n.getAttribute(a) ?? ''))]).join('\n'));
    expect((await wording('.rail-add')).split('\n').filter((line) => inches.test(line))).toEqual([]);
    await stageBins(page).first().click();
    await expect(inspector(page)).toContainText('S22L bin · IKEA SAMLA · 28.6×39.4×29.2 cm · turned');
    await expect(inspector(page).locator('[data-turned-note]')).toHaveText('Turned: 28.6 cm across the front, 39.4 cm deep.');
    expect((await wording('.inspector-pane')).split('\n').filter((line) => inches.test(line))).toEqual([]);
    await page.keyboard.press('Escape');
    await depthToggle(page).click();
    await expect(depthStrip(page).locator('[data-depth-col] title').first()).toHaveText(/^S22L bin, turned: 28\.6 cm wide, 39\.4 cm deep · At the front/);
    expect((await wording('.stage')).split('\n').filter((line) => inches.test(line))).toEqual([]);
    await openSetup(page, 'Bins');
    await expect(binRow(page, 'IKEA SAMLA', 'S22L').locator('.fixed-size')).toHaveText(['39.4 cm', '28.6 cm', '29.2 cm', '0 cm', 'yes', 'S11L']);
    expect((await wording('[role=dialog]')).split('\n').filter((line) => inches.test(line))).toEqual([]);
  });
});

test.describe('Rotate: turning a stack or an item a quarter', () => {
  test('the inspector’s Rotate and R turn it, Undo turns it back, and a reload keeps it', async ({ page }) => {
    await openEmpty(page);
    await place(page, 'S22L');
    const col = stageColumns(page).first();
    const width = async () => Math.round((await col.locator('rect').first().boundingBox())!.width);
    const wide = await width();
    await expect(inspector(page)).toContainText('15.5×11.25×11.5 in');
    await inspector(page).getByRole('button', { name: 'Rotate' }).click();
    await expect(col).toHaveAttribute('data-turned', '');
    await expect(inspector(page)).toContainText('S22L bin · IKEA SAMLA · 11.25×15.5×11.5 in · turned');
    await expect(inspector(page).locator('[data-turned-note]')).toHaveText('Turned: 11.25″ across the front, 15.5″ deep.');
    expect(await width()).toBeLessThan(wide);
    await expectSaved(page, (l) => expect(columnTurned(stacks(l)[0])).toBe(true));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');

    // R turns it back, and again (a plain key is the drawing's: the bin is clicked, so focus is no longer on the button)
    await stageBins(page).first().click();
    await page.keyboard.press('r');
    await expect(col).not.toHaveAttribute('data-turned', '');
    await expect(inspector(page).locator('[data-turned-note]')).toHaveCount(0);
    await expectSaved(page, (l) => expect('turned' in stacks(l)[0]).toBe(false));
    await page.keyboard.press('r');
    await expect(col).toHaveAttribute('data-turned', '');
    // one undo step each
    await page.keyboard.press('Control+z');
    await expect(col).not.toHaveAttribute('data-turned', '');
    await page.keyboard.press('Control+Shift+z');
    await expect(col).toHaveAttribute('data-turned', '');
    await expectSaved(page, (l) => expect(columnTurned(stacks(l)[0])).toBe(true));

    await page.reload();
    await expect(stageColumns(page).first()).toHaveAttribute('data-turned', '');
    // the free space on the shelf is what is left beside it as it stands
    await expect(page.locator('.stage')).toContainText('58.75″ free');
  });

  test('a whole stack turns together; an open-fronted bin can be turned, and the inspector says where its opening went', async ({ page }) => {
    await openWith(page, roomWith((l, shelf) => add(add(l, shelf, 'rs-xl'), shelf, 'rs-xl', first(add(l, shelf, 'rs-xl')))));
    await expect(stageBins(page)).toHaveCount(2);
    await expect(stageColumns(page)).toHaveCount(1);
    // the top bin selected: the stack under it turns as well
    await stageBins(page).last().click();
    await page.keyboard.press('r');
    await expect(stageColumns(page)).toHaveCount(1);
    await expect(stageColumns(page).first()).toHaveAttribute('data-turned', '');
    await expect(inspector(page)).toContainText('XL bin · ReadySpace · 14.75×16.5×7 in · turned');
    await expect(inspector(page).locator('[data-turned-note]')).toHaveText('Turned: 14.75″ across the front, 16.5″ deep. Its opening faces the side, not the front.');
    // drawn from the side: no opening across the front, a sliver down one edge of each bin
    await expect(page.locator('.stage-host [data-side-opening]')).toHaveCount(2);
    await expectSaved(page, (l) => {
      expect(stacks(l)).toHaveLength(1);
      // (each thing carries its own turn: both are turned)
      expect(stacks(l)[0].things.map((t) => t.turned)).toEqual([true, true]);
    });
    // it is not a problem, only a note
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    // the stack as a whole says the same
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expect(inspector(page)).toContainText('XL stack · 2 bins · 14″ tall · turned');
    await inspector(page).getByRole('button', { name: 'Rotate' }).click();
    await expect(stageColumns(page).first()).not.toHaveAttribute('data-turned', '');
    await expect(page.locator('.stage-host [data-side-opening]')).toHaveCount(0);
    // a lidded box turned has no such note
    await page.keyboard.press('Escape');
    await place(page, 'S11L');
    await page.keyboard.press('r');
    await expect(inspector(page).locator('[data-turned-note]')).toHaveText('Turned: 11.25″ across the front, 15.5″ deep.');
  });

  test('is refused with the reason where it would not fit turned; a custom item turns by its Rotate button', async ({ page }) => {
    await openEmpty(page);
    await page.locator('.rail-custom').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Item/ }).click();
    await dialogs(page).getByLabel('Width').fill('20');
    await dialogs(page).getByLabel('Depth').fill('7');
    await dialogs(page).getByLabel('Height').fill('12');
    await dialogs(page).getByRole('button', { name: /^Add to Unit 1/ }).click();
    await expect(inspector(page).getByLabel('Width')).toHaveValue('20');
    await inspector(page).getByRole('button', { name: 'Rotate' }).click();
    // the item keeps its own size; it is its place on the shelf that is marked turned
    await expect(inspector(page).getByLabel('Width')).toHaveValue('20');
    await expectSaved(page, (l) => expect(l.units[0].shelves[1].columns.map((c) => isItem(c.things[0]) && [itemsOf(c)[0].w, itemsOf(c)[0].d, columnTurned(c) || undefined])).toEqual([[20, 7, true]]));
    await page.keyboard.press('Control+z');
    await expectSaved(page, (l) => expect(l.units[0].shelves[1].columns.map((c) => isItem(c.things[0]) && [itemsOf(c)[0].w, columnTurned(c) || undefined])).toEqual([[20, undefined]]));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // 29.375 wide on a shelf 22 deep
    await place(page, '4260');
    await page.keyboard.press('r');
    await expect(toastText(page).last()).toHaveText('Turned, it does not fit here. Too deep: 4260 bin is 29.375" deep, this shelf is 22" deep.');
    await expect(page.locator('.stage-host [data-turned]')).toHaveCount(0);
  });

  test('a bin that is too deep for the shelf but fits turned goes in turned, by click and by drag, and a message says so', async ({ page }) => {
    // a shelf 10 deep: the AkroBins 30230 is 5.5 × 10.875
    await openWith(page, roomWith((l) => l, { depth: 10 }));
    await addCard(page, '30230').click();
    await expect(toastText(page).last()).toHaveText('Turned the 30230 bin to fit: this shelf is 10" deep. Rotate (R) turns it back.');
    await expect(stageColumns(page).first()).toHaveAttribute('data-turned', '');
    await expect(inspector(page)).toContainText('30230 bin · AkroBins · 10.875×5.5×5 in · turned');
    await expectSaved(page, (l) => expect(stacks(l).map((c) => [binsOf(c)[0].typeId, columnTurned(c), c.x])).toEqual([['akro-30230', true, 0]]));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // dragged: the preview is the turned footprint, and it lands turned
    const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
    await dragTo(page, await cardCentre(page, '30230'), { x: front.x + front.width * 0.6, y: front.y + front.height * 0.5 });
    await expect(page.locator('.drag-ghost')).toHaveClass(/ok/);
    await expect(page.locator('.drag-ghost')).toContainText('30230 bin, turned to fit');
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(2);
    await expect(toastText(page).last()).toHaveText('Turned the 30230 bin to fit: this shelf is 10" deep. Rotate (R) turns it back.');
    await expectSaved(page, (l) => expect(stacks(l).map((c) => columnTurned(c))).toEqual([true, true]));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // a size that fits as it is listed is not turned; one that fits neither way is refused as ever
    await addCard(page, '30210').click();
    await expectSaved(page, (l) => expect(stacks(l).map((c) => `${binsOf(c)[0].typeId} ${columnTurned(c) ? 'turned' : 'as listed'}`).sort((x, y) => x.localeCompare(y))).toEqual(['akro-30210 as listed', 'akro-30230 turned', 'akro-30230 turned']));
    await addCard(page, '30270').click();
    await expect(toastText(page).last()).toContainText('Too deep');
    await expect(stageColumns(page)).toHaveCount(3);
  });

  test('a saved custom item is turned to fit the same way', async ({ page }) => {
    await openWith(page, roomWith((l) => l, { depth: 10 }));
    await page.evaluate(() => localStorage.setItem('shelfvis.custom.v1', JSON.stringify([{ id: 't-monitor', label: 'Monitor', w: 8, d: 20, h: 12, color: '#475569' }])));
    await page.reload();
    await page.locator('.rail-custom .custom-row').first().click();
    await expect(toastText(page).last()).toHaveText('Turned the Monitor to fit: this shelf is 10" deep. Rotate (R) turns it back.');
    await expectSaved(page, (l) => expect(l.units[0].shelves[1].columns.map((c) => isItem(c.things[0]) && [itemsOf(c)[0].w, itemsOf(c)[0].d, columnTurned(c) || undefined, itemsOf(c)[0].link])).toEqual([[8, 20, true, 't-monitor']]));
  });

  test('turned sizes are what the depth strip, holding, search and every export show, and each says "turned"', async ({ page }) => {
    await openWith(page, roomWith((l, shelf) => add(add(l, shelf, 'samla-22l', null, true), shelf, 'samla-11l')));
    await depthToggle(page).click();
    const bars = depthStrip(page).locator('[data-depth-col]');
    await expect(bars.locator('title')).toHaveText([/^S22L bin, turned: 11\.25″ wide, 15\.5″ deep · At the front · 6\.5″ left behind it$/, /^S11L bin: 15\.5″ wide, 11\.25″ deep · At the front/]);
    // the bar is as wide as the box stands, like the box under it
    const bar = (await bars.first().locator('rect').first().boundingBox())!;
    const box = (await stageColumns(page).first().locator('rect').first().boundingBox())!;
    expect(Math.abs(bar.width - box.width)).toBeLessThan(2);

    // search finds it by the word
    await page.getByRole('searchbox', { name: 'Search bins and items' }).fill('turned');
    await expect(page.locator('.search-pop')).toContainText('S22L · turned');
    await page.keyboard.press('Escape');

    // the exports
    await page.getByRole('button', { name: 'Export' }).click();
    const svg = await downloadFrom(page, () => page.getByRole('button', { name: 'Download SVG (scalable)' }).click());
    expect(svg.text).toContain('SAMLA 22 l / 6 gal (turned)');
    expect(svg.text).toContain('data-turned');
    const png = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG image' }).click()]);
    expect(png[0].suggestedFilename()).toMatch(/\.png$/);
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    const text = await page.getByRole('textbox', { name: 'Text export' }).inputValue();
    expect(text).toContain('S22L stack × 1, turned  (11.25 W × 15.5 D, 11.5 tall)');
    expect(text).toContain('S11L stack × 1  (15.5 W × 11.25 D, 6 tall)');
    const csv = await downloadFrom(page, () => page.getByRole('button', { name: 'Download CSV (Excel / Sheets)' }).click());
    const [head, turned, plain] = csv.text.trim().split(/\r?\n/);
    // (how far back each stands came as a last column with version 6: both are at the front)
    expect(head.endsWith('Width (in),Depth (in),Height (in),From left (in),Turned,From front (in)')).toBe(true);
    expect(turned.endsWith(',11.25,15.5,11.5,0,yes,0')).toBe(true);
    expect(plain.endsWith(',15.5,11.25,6,11.25,,0')).toBe(true);
    // the layout file keeps it
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    const file = await downloadFrom(page, () => pane(page).getByRole('button', { name: 'Download this layout (.json)' }).click());
    const saved = JSON.parse(file.text) as Layout;
    expect(saved.version).toBe(6);
    expect(stacks(saved).map((c) => columnTurned(c))).toEqual([true, false]);
    // the printed list
    await page.getByRole('tab', { name: 'Picture / print' }).click();
    await page.evaluate(() => (window.print = () => {}));
    await page.getByRole('button', { name: /^Print/ }).click();
    await expect(page.locator('.print-page').first().locator('.print-table tbody tr td:nth-child(3)')).toHaveText(['S22L, turned', 'S11L']);
    await page.reload();

    // in holding it is still turned, and says so
    await stageBins(page).first().click();
    await inspector(page).getByRole('button', { name: 'Holding' }).click();
    await expect(page.locator('.hold-card')).toContainText('S22L, turned');
    await expectSaved(page, (l) => expect(l.holding.map((c) => isBin(c.things[0]) && columnTurned(c))).toEqual([true]));
  });
});

test.describe('the stacking rule, and stacks of more than one size', () => {
  test('a layout stacks only identical bins until Placement rules says boxes that share a lid may stack too', async ({ page }) => {
    await openEmpty(page);
    await place(page, '4244');
    // the 20 Qt box is selected: a 12 Qt box still goes beside it
    await place(page, '4243');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4244'], ['sterilite-4243']]));
    await page.keyboard.press('Control+z');
    await expect(stageBins(page)).toHaveCount(1);

    await openSetup(page, 'Placement rules');
    const rules = dialogs(page);
    await expect(rules.getByRole('radio', { name: /^Stack only identical bins/ })).toBeChecked();
    await expect(rules.getByRole('radio', { name: /^Also stack boxes that share a lid/ })).not.toBeChecked();
    await rules.getByRole('radio', { name: /^Also stack boxes that share a lid/ }).check();
    await rules.getByRole('button', { name: 'Done' }).click();
    await expectSaved(page, (l) => expect(l.settings.stacking).toBe('lid'));

    // now it goes on the selected stack: same lid, the maker says
    await stageBins(page).first().click();
    await place(page, '4243');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4244', 'sterilite-4243']]));
    await expect(stageColumns(page)).toHaveCount(1);
    // the stack is as tall as the two together, and each bin is drawn at its own height
    const [low, high] = await Promise.all([stageBins(page).nth(0).locator('rect').first().boundingBox(), stageBins(page).nth(1).locator('rect').first().boundingBox()]);
    expect(low!.height / high!.height).toBeCloseTo(9 / 5.375, 1);
    expect(high!.y + high!.height).toBeLessThanOrEqual(low!.y + 2);

    // the inspector names the size of each level, and the stack by its sizes
    const levels = inspector(page).locator('.levels .level');
    await expect(levels.locator('.level-size')).toHaveText(['4243', '4244']);
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expect(inspector(page)).toContainText('4244+4243 stack · 2 bins · 14.375″ tall');
    await expect(inspector(page).locator('[data-mixed-note]')).toBeVisible();
    // each bin is counted under its own size
    await expect(addCard(page, '4244').locator('.bin-card-n')).toHaveText('1');
    await expect(addCard(page, '4243').locator('.bin-card-n')).toHaveText('1');
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');

    // a box of another lid goes beside the stack, even with the stack selected
    await place(page, 'S11L');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4244', 'sterilite-4243'], ['samla-11l']]));
    // and so does one more 12 Qt box: the stack would be too tall (19.75″ on a 17″ tier)
    await stageBins(page).first().click();
    await place(page, '4243');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4244', 'sterilite-4243'], ['samla-11l'], ['sterilite-4243']]));
  });

  test('dragged onto a stack: on it where the lids match, refused across lid groups when nothing can give way', async ({ page }) => {
    // a shelf just wide enough for one 20 Qt box, so nothing can be pushed aside
    // (smaller things on larger ones off: with it on, the S5L would stand on the box's flat lid)
    const narrow = roomWith((l, shelf) => add(l, shelf, 'sterilite-4244'), { stacking: 'lid', freeStack: false });
    narrow.units[0].shelves[1].w = 17;
    await openWith(page, narrow);
    const target = await centre(stageBins(page).first());
    await dragTo(page, await cardCentre(page, 'S5L'), { x: target.x, y: target.y - 40 });
    await page.mouse.up();
    await expect(toastText(page).last()).toContainText('S5L and 4244 do not share a lid, so one can\'t go on the other.');
    await expect(stageBins(page)).toHaveCount(1);
    await dragTo(page, await cardCentre(page, '4243'), { x: target.x, y: target.y - 40 });
    await page.mouse.up();
    await expect(stageBins(page)).toHaveCount(2);
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4244', 'sterilite-4243']]));

    // in a layout that stacks only identical bins, the same drop is refused with that rule
    const strict = roomWith((l, shelf) => add(l, shelf, 'sterilite-4244'), { freeStack: false });
    strict.units[0].shelves[1].w = 17;
    await openWith(page, strict);
    const again = await centre(stageBins(page).first());
    await dragTo(page, await cardCentre(page, '4243'), { x: again.x, y: again.y - 40 });
    await page.mouse.up();
    await expect(toastText(page).last()).toContainText('Bins only stack on identical bins: 4243 can\'t go on 4244.');
    await expect(stageBins(page)).toHaveCount(1);
  });

  test('switching back to identical bins moves nothing: each mixed stack is listed as a problem until it is taken apart', async ({ page }) => {
    const mixed = roomWith((l, shelf) => {
      let next = add(l, shelf, 'sterilite-4244');
      next = add(next, shelf, 'sterilite-4243', first(next));
      next = add(next, shelf, 'sterilite-4243');
      return add(next, shelf, 'sterilite-4244', next.units[0].shelves[1].columns[1].id);
    }, { stacking: 'lid', freeStack: false });
    await openWith(page, mixed);
    await expect(stageColumns(page)).toHaveCount(2);
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');

    await setStacking(page, 'Stack only identical bins');
    // the change is asked about first, with what it would leave wrong
    const ask = dialogs(page).last();
    await expect(ask).toContainText('Changing the stacking rule creates 2 problems');
    await ask.getByRole('button', { name: 'Apply anyway' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(problems(page)).toHaveText([
      'Unit 1 › Tier 3, column 1: this stack mixes sizes (4244, 4243), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.',
      'Unit 1 › Tier 3, column 2: this stack mixes sizes (4243, 4244), but this layout stacks only identical bins. Take it apart, or allow boxes that share a lid in Setup → Placement rules.',
    ]);
    // nothing moved
    await expectSaved(page, (l) => {
      expect(l.settings.stacking).toBe('identical');
      expect(sizes(l)).toEqual([['sterilite-4244', 'sterilite-4243'], ['sterilite-4243', 'sterilite-4244']]);
      expect(stacks(l).map((c) => c.x)).toEqual(stacks(mixed).map((c) => c.x));
    });
    // taking one apart clears its problem
    await stageBins(page).nth(1).click();
    await inspector(page).getByRole('button', { name: 'Holding' }).click();
    await expect(problems(page)).toHaveCount(1);
    // and allowing lids again clears the other
    await setStacking(page, 'Also stack boxes that share a lid');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  test('a mixed stack that comes with imported data is shown as it is, with its problem; the exports name each level', async ({ page }) => {
    // made where lids may stack, then opened in a layout that stacks only identical bins (as a file edited by hand would be)
    const mixed = roomWith((l, shelf) => {
      const next = add(l, shelf, 'sterilite-4244');
      return add(next, shelf, 'sterilite-4243', first(next));
    }, { stacking: 'lid', freeStack: false });
    await openWith(page, { ...mixed, settings: { ...mixed.settings, stacking: 'identical' } });
    await expect(stageBins(page)).toHaveCount(2);
    await expect(problems(page)).toHaveCount(1);
    await expect(problems(page)).toContainText('this stack mixes sizes (4244, 4243)');
    await depthToggle(page).click();
    // a mixed stack is named by its layers, bottom first, with no count ("×2" would read as two of the whole stack)
    await expect(depthStrip(page).locator('[data-depth-col] title')).toHaveText([/^4244\+4243 stack: 16\.5″ wide, 11\.25″ deep · At the front/]);
    await expect(depthStrip(page).locator('[data-depth-col] text')).toHaveText(['4244+4243']);

    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    const text = await page.getByRole('textbox', { name: 'Text export' }).inputValue();
    expect(text).toContain('4244+4243 stack  (16.5 W × 11.25 D, 14.375 tall)');
    const csv = await downloadFrom(page, () => page.getByRole('button', { name: 'Download CSV (Excel / Sheets)' }).click());
    const rows = csv.text.trim().split(/\r?\n/).slice(1);
    expect(rows.map((r) => r.split(',').slice(-6, -2).join(','))).toEqual(['16.5,11.25,9,0', '16.5,11.25,5.375,0']);
    await page.getByRole('tab', { name: 'Picture / print' }).click();
    const svg = await downloadFrom(page, () => page.getByRole('button', { name: 'Download SVG (scalable)' }).click());
    expect(svg.text).toContain('Sterilite 20 Qt Storage Box');
    expect(svg.text).toContain('Sterilite 12 Qt Storage Box');
    await page.evaluate(() => (window.print = () => {}));
    await page.getByRole('button', { name: /^Print/ }).click();
    await expect(page.locator('.print-page').first().locator('.print-table tbody tr td:nth-child(3)')).toHaveText(['4243', '4244']);
  });

  test('Setup → Bins: "Stacks with" shows what the maker says for built-in sizes, and is a choice for Custom bins', async ({ page }) => {
    const bins: BinRegistry = { ...emptyBins(), mine: [TOTE] };
    await openWith(page, roomWith((l, shelf) => add(l, shelf, 'sterilite-4243'), { stacking: 'lid', freeStack: false, bins }), undefined, bins);
    await expect(customBins(page).locator('.bin-card-code')).toHaveText(['TOTE']);
    // nothing chosen yet: the tote goes beside the box, even with the box selected
    await stageBins(page).first().click();
    await place(page, 'TOTE');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4243'], [TOTE.id]]));
    await page.keyboard.press('Control+z');
    await expect(stageBins(page)).toHaveCount(1);

    await openSetup(page, 'Bins');
    // built-in: only where the maker says so in writing
    await expect(binRow(page, 'IKEA SAMLA', 'S11L').locator('[data-stacks-with]')).toHaveText('S22L');
    await expect(binRow(page, 'IKEA SAMLA', 'S1L').locator('[data-stacks-with]')).toHaveText('—');
    await expect(binRow(page, 'Sterilite', '4243').locator('[data-stacks-with]')).toHaveText('4244');
    await expect(binRow(page, 'Sterilite', '3932').locator('[data-stacks-with]')).toHaveText('—');
    // the open-fronted lines have no such column: none of their sizes takes a lid
    await expect(binsSection(page, 'ReadySpace').locator('[data-stacks-with]')).toHaveCount(0);
    // one's own: a choice
    const choice = binsSection(page, 'Custom bins').getByRole('combobox', { name: 'TOTE stacks with' });
    await expect(choice).toHaveValue('');
    await expect(choice.locator('option').first()).toHaveText('Only its own size');
    await choice.selectOption({ label: 'Sterilite 4243, 4244' });
    await expect(async () => expect((await savedBins(page))!.mine[0].lid).toBe('sterilite-4243-4244')).toPass();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();

    // now the tote goes on the box
    await stageBins(page).first().click();
    await place(page, 'TOTE');
    await expectSaved(page, (l) => expect(sizes(l)).toEqual([['sterilite-4243', TOTE.id]]));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expect(inspector(page)).toContainText('4243+TOTE stack · 2 bins · 10.875″ tall');

    // taking the choice back is asked about: it would leave that stack wrong
    await openSetup(page, 'Bins');
    await binsSection(page, 'Custom bins').getByRole('combobox', { name: 'TOTE stacks with' }).selectOption('');
    await expect(dialogs(page).last()).toContainText('do not share a lid');
  });
});

/** Every stack as [id, place, [bin id, permanent ID, size]…]; version 3 names the size on the stack. */
const shape = (l: Layout) =>
  [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding].map((c) =>
    isStack(c) ? [c.id, c.x, ...inColumn(c).map((b) => [b.id, b.ref, b.typeId ?? (c as { typeId?: string }).typeId])] : [c.id, c.x, inColumn(c)[0].ref],
  );
test.describe('data from before a bin carried its own size (layout version 3)', () => {

  test('what the browser holds is brought up to date when the app opens: nothing moves, nothing is said', async ({ page }) => {
    expect(DEMO_V3.version).toBe(3);
    await openWith(page, DEMO_V3, undefined, DEMO_BINS);
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await expect(page.getByRole('status').filter({ hasText: /sizes|Got it/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Got it' })).toHaveCount(0);
    await expectSaved(page, (l) => {
      expect(l.version).toBe(6);
      // (smaller things on larger ones comes on with version 6: every stack of the old layout is of one size, so none is made wrong)
      expect(l.settings).toEqual({ ...DEMO_V3.settings, stacking: 'identical', freeStack: true });
      expect(shape(l)).toEqual(shape(DEMO_V3));
      expect(l.lastRef).toEqual(DEMO_V3.lastRef);
      expect(JSON.stringify(l)).not.toContain('"turned"');
    });
    expect(await savedLayout(page)).toEqual(DEMO);
    // and it works as ever: a bin stacks on its own size, and the rule is the old one
    await openSetup(page, 'Placement rules');
    await expect(dialogs(page).getByRole('radio', { name: /^Stack only identical bins/ })).toBeChecked();
  });

  test('a version-3 layout file imports as it was', async ({ page }) => {
    expect(JSON.parse(DEMO_FILE).version).toBe(3);
    await openEmpty(page);
    await openBackupTab(page);
    await chooseFile(importInput(page), 'old-room.shelfvis.json', DEMO_FILE);
    await pane(page).getByRole('button', { name: 'Import as a new layout' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expectSaved(page, (l) => {
      expect(l.version).toBe(6);
      expect(shape(l)).toEqual(shape(DEMO_V3));
      expect(l.settings.stacking).toBe('identical');
    });
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  test('a version-2 full backup, with its version-3 layouts and a two-line checklist, restores on a first visit', async ({ page }) => {
    const { binTypes: _types, ...v3 } = demoFile;
    const old = JSON.stringify({
      schema: 'shelfvis-backup', version: 2, exportedAt: '2026-11-28T10:00:00.000Z', activeId: v3.id, layouts: [v3],
      bins: DEMO_BINS, customLibrary: [], preferences: { theme: 'light', view: { shelfId: null, depth: false }, add: { readyspace: true, akrobins: false }, units: 'in' },
    });
    await openFresh(page);
    await chooseFile(setup(page).locator('input[type=file]'), 'shelfvis-backup-2026-11-28.json', old);
    await setup(page).getByRole('button', { name: 'Restore this backup' }).click();
    await expect(toastText(page)).toHaveText(['Restored 1 layout from your backup.']);
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(async () => {
      const store = await savedStore(page);
      expect(store.layouts.map((l) => l.version)).toEqual([6]);
      expect(shape(store.layouts[0])).toEqual(shape(DEMO_V3));
      expect(await savedBins(page)).toEqual(DEMO_BINS);
    }).toPass();
    // their short list stays short: the lines the file had not heard of are unticked
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace']);
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  test('a file written by a newer version is refused, saying what to do', async ({ page }) => {
    await openEmpty(page);
    await openBackupTab(page);
    await chooseFile(importInput(page), 'newer.json', JSON.stringify({ ...JSON.parse(DEMO_FILE), version: 7 }));
    await expect(pane(page).locator('.err-box')).toContainText('This layout was saved by a newer version of ShelfVis (layout version 7; this one reads up to version 6). Reload the page to update, then try again.');
    await chooseFile(importInput(page), 'newer-backup.json', JSON.stringify({ schema: 'shelfvis-backup', version: 6, layouts: [DEMO], bins: DEMO_BINS }));
    await expect(pane(page).locator('.err-box')).toContainText('This backup was made by a newer version of ShelfVis (backup version 6; this one reads up to version 5).');
  });
});
