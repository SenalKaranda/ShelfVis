import type { Page } from '@playwright/test';
import { defaultLayout } from '../src/model/defaults';
import type { Column, CustomItem, Layout, Settings, Thing } from '../src/model/types';
import {
  addCard, centre, customPanel, DEMO, DEMO_BINS, depthStrip, depthToggle, dialogs, dragTo, expect, expectSaved, inspector, LIBRARY_KEY, openSetup, openWith, pxPerInch,
  savedLayout, stageBins, stageColumns, STORE_KEY, test, toastText,
} from './helpers';

let n = 0;
const bin = (typeId: string): Thing => {
  n++;
  return { kind: 'bin', id: `b${n}`, ref: `B-${String(n).padStart(3, '0')}`, typeId, label: '', contents: '', notes: '', color: null };
};

/**
 * The room a new layout has (one unit; Tier 3 is 70 wide, 22 deep, 17 clear) with these columns
 * stood on Tier 3 as [x, z, things bottom first], ids c1, c2…
 */
function room(cols: Array<[x: number, z: number, things: Thing[]]>, opts: { settings?: Partial<Settings>; w?: number } = {}): Layout {
  const l = { ...defaultLayout('Garage'), id: 'l-garage' };
  l.settings = { ...l.settings, ...opts.settings };
  if (opts.w) l.units[0].shelves[1].w = opts.w;
  l.units[0].shelves[1].columns = cols.map(([x, z, things], i): Column => ({ id: `c${i + 1}`, x, z, things }));
  l.lastRef = { bin: n, item: n };
  return l;
}
const tier3 = (l: Layout) => l.units[0].shelves[1];
const column = (l: Layout, id: string) => tier3(l).columns.find((c) => c.id === id)!;
const problems = (page: Page) => page.locator('.rail-problems .problems li.error');
const depthWords = (page: Page) => inspector(page).locator('[data-depth-words]');
const planShape = (page: Page, id: string) => depthStrip(page).locator(`[data-depth-col="${id}"] > rect`).first();

test.describe('front to back', () => {
  test('Push to back and Pull to front, by the inspector’s buttons and by B and F; Alt+↑ and Alt+↓ move it a step; a reload keeps it', async ({ page }) => {
    await openWith(page, room([[0, 0, [bin('samla-5l')]]]));
    await stageBins(page).first().click();
    await expect(depthWords(page)).toHaveText('At the front');
    const pull = inspector(page).getByRole('button', { name: 'Pull to front' });
    const push = inspector(page).getByRole('button', { name: 'Push to back' });
    await expect(pull).toBeDisabled();
    await push.click();
    await expect(depthWords(page)).toHaveText('At the back');
    await expect(push).toBeDisabled();
    await expectSaved(page, (l) => expect(column(l, 'c1').z).toBe(14.25)); // 22 − 7.75
    await pull.click();
    await expect(depthWords(page)).toHaveText('At the front');
    await expectSaved(page, (l) => expect(column(l, 'c1').z).toBe(0));

    // the keys (focus is on a button: plain keys still work there)
    await page.keyboard.press('b');
    await expect(depthWords(page)).toHaveText('At the back');
    await page.keyboard.press('f');
    await expect(depthWords(page)).toHaveText('At the front');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(depthWords(page)).toHaveText('0.25″ from the front');
    await page.keyboard.press('Alt+Shift+ArrowUp');
    await expect(depthWords(page)).toHaveText('1.25″ from the front');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(depthWords(page)).toHaveText('1″ from the front');
    // a run of nudges is one undo step, as from side to side
    await page.keyboard.press('Control+z');
    await expect(depthWords(page)).toHaveText('At the front');
    await page.keyboard.press('Control+Shift+z');
    await expect(depthWords(page)).toHaveText('1″ from the front');
    await expectSaved(page, (l) => expect(column(l, 'c1')).toMatchObject({ x: 0, z: 1 }));
    await page.reload();
    await stageBins(page).first().click();
    await expect(depthWords(page)).toHaveText('1″ from the front');
  });

  test('a nudge or slide that cannot go says which way, and what is in the way', async ({ page }) => {
    // 30239 ×2 at the front, an S5L right behind them
    await openWith(page, room([[0, 0, [bin('akro-30239'), bin('akro-30239')]], [0, 10.875, [bin('samla-5l')]]]));
    const before = await savedLayout(page);
    await depthToggle(page).click();
    await planShape(page, 'c2').click();
    await expect(depthWords(page)).toHaveText('10.875″ from the front');
    // a column of one bin, picked in the plan, is called what it is
    await expect(inspector(page).locator('.eyebrow').first()).toHaveText('S5L bin · 6″ tall');
    await expect(inspector(page).getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(toastText(page).last()).toHaveText("Can't go further forward: the 30239 stack ×2 is right in front of it.");
    await planShape(page, 'c1').click();
    await expect(depthWords(page)).toHaveText('At the front');
    await page.keyboard.press('b');
    await expect(toastText(page).last()).toHaveText("Can't go further back: the S5L bin is right behind it.");
    await page.keyboard.press('ArrowLeft');
    await expect(toastText(page).last()).toHaveText('It is at the left end of the shelf already.');
    expect(await savedLayout(page)).toEqual(before);
  });

  test('a back row: an AkroBin stack in front, SAMLA boxes behind on the 22″ shelf, no problem; the front view and the plan say which is behind', async ({ page }) => {
    // 30239 ×2 (10.875″ deep) at the front, an S5L (7.75″ deep) pushed to the back behind it;
    // a single 30235 in front of two S5L that stand out above it
    await openWith(page, room([[0, 0, [bin('akro-30239'), bin('akro-30239')]], [0, 14.25, [bin('samla-5l')]], [14, 0, [bin('akro-30235')]], [14, 14.25, [bin('samla-5l'), bin('samla-5l')]]]));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await expect(problems(page)).toHaveCount(0);
    // drawn pale behind what is in front of them, outlined where they are hidden
    await expect(page.locator('.stage-host g[data-col-id="c2"]')).toHaveAttribute('data-behind', '');
    await expect(page.locator('.stage-host g[data-col-id="c4"]')).toHaveAttribute('data-behind', '');
    await expect(page.locator('.stage-host g[data-col-id="c1"]')).not.toHaveAttribute('data-behind', '');
    await expect(page.locator('.stage-host [data-hidden-outline]')).toHaveCount(2);
    // where its top is in plain view, it says how far back it is (written with ″, as the app writes lengths;
    // its tooltip is plain text, with a straight ")
    await expect(page.locator('.stage-host g[data-col-id="c4"]')).toContainText('↑ 14.25″ back');
    await expect(page.locator('.stage-host g[data-col-id="c4"] title').first()).toContainText('14.25" back, behind something');
    await expect(page.locator('.stage-host g[data-col-id="c2"] text', { hasText: '↑' })).toHaveCount(0);

    // the part that shows is the box behind: a click there selects it
    const ppi = await pxPerInch(page);
    const sliver = (await page.locator('.stage-host g[data-col-id="c2"] rect').first().boundingBox())!;
    await page.mouse.click(sliver.x + sliver.width - 1.3 * ppi, sliver.y + sliver.height / 2);
    await expect(inspector(page)).toContainText('S5L bin');
    await expect(depthWords(page)).toHaveText('At the back');
    await expect(inspector(page).locator('[data-depth-near]')).toHaveText('Behind the 30239 stack ×2.');
    await page.keyboard.press('Escape');

    // the plan: each where it stands, with what is left behind it
    await depthToggle(page).click();
    await expect(depthStrip(page).locator('[data-depth-col] > title')).toHaveText([
      '30239 stack ×2: 8.25″ wide, 10.875″ deep · At the front · 3.375″ left behind it',
      'S5L bin: 11″ wide, 7.75″ deep · At the back',
      '30235 bin: 11″ wide, 10.875″ deep · At the front · 3.375″ left behind it',
      'S5L stack ×2: 11″ wide, 7.75″ deep · At the back',
    ]);
    // the free figure counts only what is clear from front to back: 70″ less the two 11″ rows
    const free = page.locator('.chip-stat', { hasText: 'free' });
    await expect(free).toHaveText('48″ free');
    await expect(free).toHaveAttribute('title', 'Width of this shelf that is clear from front to back. Room in front of or behind something is not counted.');
  });

  test('in the plan a column is dragged front to back as well as from side to side, and snaps to the back of what stands in front', async ({ page }) => {
    await openWith(page, room([[0, 0, [bin('akro-30235')]], [30, 0, [bin('samla-5l')]]]));
    await depthToggle(page).click();
    const ppi = await pxPerInch(page);
    const from = await centre(planShape(page, 'c2'));
    // to the left end of the shelf, about 11.25″ back: within an inch of the AkroBin's back (10.875″)
    await dragTo(page, from, { x: from.x - 30 * ppi, y: from.y - 11.25 * ppi });
    await expect(page.locator('.drag-ghost')).not.toHaveClass(/bad/);
    await page.mouse.up();
    await expectSaved(page, (l) => expect(column(l, 'c2')).toMatchObject({ x: 0, z: 10.875 }));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await expect(depthWords(page)).toHaveText('10.875″ from the front');
    await expect(inspector(page).locator('[data-depth-near]')).toHaveText('Behind the 30235 bin.');

    // onto the AkroBin: it carries nothing smaller, and nothing is pushed aside in the plan
    const before = await savedLayout(page);
    const box = await centre(planShape(page, 'c2'));
    await dragTo(page, box, { x: box.x + 0.5 * ppi, y: box.y + 9 * ppi });
    await expect(page.locator('.drag-ghost')).toHaveClass(/bad/);
    await expect(page.locator('.drag-ghost')).toContainText('An AkroBin has an open top: only AkroBins of the same size go on it.');
    await page.mouse.up();
    await expect(toastText(page).last()).toContainText('Overlaps the 30235 bin');
    expect(await savedLayout(page)).toEqual(before);
  });
});

test.describe('a bin that says nothing goes on top of it', () => {
  test('ticked with two things on it, it asks first; Move to Holding takes them off in one step, and a drop on it goes beside and says why', async ({ page }) => {
    // an S5L with two S1L on it
    const fragile = bin('samla-5l');
    await openWith(page, room([[0, 0, [fragile, bin('samla-1l'), bin('samla-1l')]]]));
    const before = await savedLayout(page);
    await page.locator(`.stage-host [data-bin-id="${fragile.id}"]`).click({ position: { x: 4, y: 40 } });
    await expect(inspector(page)).toContainText(`S5L bin`);
    const box = inspector(page).locator('[data-no-top]');
    await expect(box).toContainText('Nothing goes on top of it: this bin only, not even another S5L');
    await box.getByRole('checkbox').click();
    await expect(dialogs(page)).toHaveAccessibleName(`2 things stand on ${fragile.ref}. Move them to Holding?`);
    // Cancel: nothing changes, and the box is not ticked
    await dialogs(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(box.getByRole('checkbox')).not.toBeChecked();
    expect(await savedLayout(page)).toEqual(before);

    await box.getByRole('checkbox').click();
    await dialogs(page).getByRole('button', { name: 'Move to Holding' }).click();
    await expect(toastText(page).last()).toHaveText(`Moved 2 things to Holding: nothing goes on top of ${fragile.ref} now.`);
    await expect(box.getByRole('checkbox')).toBeChecked();
    await expect(inspector(page).locator('[data-top-note]')).toHaveText('Nothing goes on top of this bin (ticked below). Other S5L bins carry what their size allows.');
    await expectSaved(page, (l) => {
      expect(column(l, 'c1').things.map((t) => [t.id, t.noTop])).toEqual([[fragile.id, true]]);
      expect(l.holding.map((c) => c.things.length)).toEqual([2]);
    });
    await expect(problems(page)).toHaveCount(0);

    // one step: Ctrl+Z puts them back, and the box is not ticked
    await page.keyboard.press('Control+z');
    await expectSaved(page, (l) => expect(column(l, 'c1').things).toHaveLength(3));
    await expect(box.getByRole('checkbox')).not.toBeChecked();
    await page.keyboard.press('Control+Shift+z');
    await expectSaved(page, (l) => expect(column(l, 'c1').things).toHaveLength(1));

    // an S1L dropped on its top goes beside it, and the drag says why
    const ppi = await pxPerInch(page);
    const top = (await page.locator(`.stage-host [data-bin-id="${fragile.id}"]`).boundingBox())!;
    const card = await centre(addCard(page, 'S1L'));
    await dragTo(page, card, { x: top.x + top.width / 2, y: top.y + 1 * ppi });
    await expect(page.locator('.drag-ghost')).toContainText(`Nothing goes on top of ${fragile.ref} (it says so).`);
    await page.mouse.up();
    await expectSaved(page, (l) => expect(tier3(l).columns.map((c) => c.things.length)).toEqual([1, 1]));

    // the text export says so
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    expect(await page.getByRole('textbox', { name: 'Text export' }).inputValue()).toMatch(new RegExp(`L1 ${fragile.ref} \\[[^\\]]+\\] \\(no label\\), nothing on top`));
  });
});

test.describe('smaller things on larger ones', () => {
  test('a small lidded box goes on the lid of a larger one; a long item is turned to fit on one, and is told so', async ({ page }) => {
    await openWith(page, room([[0, 0, [bin('samla-22l')]], [30, 0, [bin('samla-11l')]]]));
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify([{ id: 't-case', label: 'Case', w: 8, d: 12, h: 3, color: '#475569' }])), LIBRARY_KEY);
    await page.reload();

    const big = await centre(stageBins(page).first());
    await dragTo(page, await centre(addCard(page, 'S1L')), { x: big.x, y: big.y - 40 });
    await expect(page.locator('.drag-ghost')).toContainText('Stack it here');
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(2);
    await expectSaved(page, (l) => expect(column(l, 'c1').things.map((t) => t.kind === 'bin' && t.typeId)).toEqual(['samla-22l', 'samla-1l']));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
    await inspector(page).getByRole('button', { name: 'Select whole stack' }).click();
    await expect(inspector(page)).toContainText('S22L+S1L stack · 2 bins · 15.5″ tall');
    await page.keyboard.press('Escape');

    // 8″ wide and 12″ deep: too deep for the S11L's 11.25″ top as it is, not when turned
    const small = (await stageColumns(page).nth(1).locator('rect').first().boundingBox())!;
    const card = customPanel(page).getByRole('button', { name: /^Place Case:/ });
    await dragTo(page, await centre(card), { x: small.x + small.width / 2, y: small.y - 10 });
    await expect(page.locator('.drag-ghost')).toContainText('Stack it here, turned to fit');
    await page.mouse.up();
    await expect(toastText(page).last()).toHaveText('Turned the Case to fit on the S11L bin. It is 12" across the front now.');
    await expectSaved(page, (l) => expect(column(l, 'c2').things.map((t) => [t.kind, !!t.turned])).toEqual([['bin', false], ['item', true]]));
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  for (const [typeId, code, line] of [['akro-30250', '30250', 'An AkroBin has an open top: only AkroBins of the same size go on it.'], ['rs-xl', 'XL', 'A ReadySpace bin has an open top: only ReadySpace bins of the same size go on it.']]) {
    test(`an open ${code} bin carries nothing smaller: the drop says why, and how much room is missing`, async ({ page }) => {
      // a shelf just wide enough for it (16.5″ of 17″), so nothing can be pushed aside
      await openWith(page, room([[0, 0, [bin(typeId)]]], { w: 17 }));
      const before = await savedLayout(page);
      const target = await centre(stageBins(page).first());
      await dragTo(page, await centre(addCard(page, 'S1L')), { x: target.x, y: target.y - 30 });
      const reason = `${line} No room to push things aside: S1L bin needs 7", and only 0.5" is free on this shelf.`;
      await expect(page.locator('.drag-ghost')).toHaveClass(/bad/);
      await expect(page.locator('.drag-ghost')).toContainText(reason);
      await page.mouse.up();
      await expect(toastText(page).last()).toHaveText(reason);
      expect(await savedLayout(page)).toEqual(before);
    });
  }

  test('aimed at the top of an open bin on a shelf with room, it goes beside it, and both the drag and the drop say why', async ({ page }) => {
    await openWith(page, room([[0, 0, [bin('akro-30250')]]]));
    const target = await centre(stageBins(page).first());
    await dragTo(page, await centre(addCard(page, 'S1L')), { x: target.x, y: target.y - 30 });
    const ghost = page.locator('.drag-ghost');
    await expect(ghost).toHaveClass(/ok/);
    await expect(ghost.locator('.aside')).toHaveText('An AkroBin has an open top: only AkroBins of the same size go on it. It goes beside it.');
    await page.mouse.up();
    await expect(toastText(page).last()).toHaveText('An AkroBin has an open top: only AkroBins of the same size go on it. Put beside it instead.');
    await expectSaved(page, (l) => {
      expect(tier3(l).columns).toHaveLength(2);
      expect(tier3(l).columns.every((c) => c.things.length === 1 && c.z === 0)).toBe(true);
    });
  });

  test('aimed low at a top that would take it, it goes beside and the drag says where to aim; aimed at the top half of the top, it goes on', async ({ page }) => {
    await openWith(page, room([[0, 0, [bin('samla-22l')]]]));
    const box = (await stageBins(page).first().boundingBox())!;
    const ghost = page.locator('.drag-ghost');
    // low on its side
    await dragTo(page, await centre(addCard(page, 'S1L')), { x: box.x + box.width / 2, y: box.y + box.height * 0.8 });
    await expect(ghost).toHaveClass(/ok/);
    await expect(ghost).toContainText('from the left');
    await expect(ghost.locator('.aim')).toHaveText('Aim at its top to stack it.');
    await expect(ghost.locator('.aside')).toHaveCount(0);
    // up to the upper half of its top: on it, and nothing more is said
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3, { steps: 5 });
    await expect(ghost).toContainText('Stack it here');
    await expect(ghost.locator('.aim')).toHaveCount(0);
    // back down, and let go: beside it
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8, { steps: 5 });
    await expect(ghost.locator('.aim')).toHaveCount(1);
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(2);
    await expectSaved(page, (l) => expect(tier3(l).columns.every((c) => c.things.length === 1)).toBe(true));
    // a plain move along the floor, with nothing to stack on, says nothing about aiming
    const empty = (await page.locator('.stage-host [data-front]').boundingBox())!;
    await dragTo(page, await centre(addCard(page, 'S1L')), { x: empty.x + empty.width * 0.8, y: empty.y + empty.height * 0.9 });
    await expect(ghost).toHaveClass(/ok/);
    await expect(ghost.locator('.aim')).toHaveCount(0);
    await page.mouse.up();
  });

  test('a small lidded box dropped on a taller SAMLA stack at the back, where it shows above a shorter AkroBin in front, goes on that stack', async ({ page }) => {
    // a 30235 AkroBin (5″ tall) at the front; two S5L (12″ tall) right behind it
    await openWith(page, room([[0, 0, [bin('akro-30235')]], [0, 14.25, [bin('samla-5l'), bin('samla-5l')]]]));
    const ghost = page.locator('.drag-ghost');
    const front = (await page.locator('.stage-host g[data-col-id="c1"] [data-bin-id]').boundingBox())!;
    const back = (await page.locator('.stage-host g[data-col-id="c2"] [data-bin-id]').last().boundingBox())!;
    const card = await centre(addCard(page, 'S1L'));
    // low on the AkroBin: it is the AkroBin the pointer is on, which takes nothing smaller, and nothing is said about the stack behind
    await dragTo(page, card, { x: front.x + front.width / 2, y: front.y + front.height * 0.8 });
    await expect(ghost).toHaveClass(/ok/);
    await expect(ghost.locator('.aim')).toHaveCount(0);
    // the top half of the AkroBin: it says why the AkroBin does not take it
    await page.mouse.move(front.x + front.width / 2, front.y + front.height * 0.2, { steps: 5 });
    await expect(ghost.locator('.aside')).toHaveText('An AkroBin has an open top: only AkroBins of the same size go on it. It goes beside it.');
    // the top half of the S5L that shows above it, at the back: on that stack
    await page.mouse.move(back.x + back.width / 2, back.y + back.height * 0.25, { steps: 5 });
    await expect(ghost).toContainText('Stack it here');
    await expect(ghost.locator('.aside')).toHaveCount(0);
    await page.mouse.up();
    await expectSaved(page, (l) => {
      expect(column(l, 'c2').things.map((t) => t.kind === 'bin' && t.typeId)).toEqual(['samla-5l', 'samla-5l', 'samla-1l']);
      expect(column(l, 'c2')).toMatchObject({ x: 0, z: 14.25 });
      expect(column(l, 'c1').things).toHaveLength(1);
    });
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });

  test('the switch in Setup → Placement rules: off, each such stack is listed as a problem and nothing moves; on again, all is well', async ({ page }) => {
    const lamp: CustomItem = { kind: 'item', id: 'i-lamp', ref: 'I-001', label: 'Lamp', w: 6, d: 6, h: 4, contents: '', notes: '', color: '#475569' };
    const layout = room([[0, 0, [bin('samla-22l'), bin('samla-1l')]], [20, 0, [bin('sterilite-4243'), lamp]], [40, 0, [bin('samla-5l'), bin('samla-5l')]]]);
    await openWith(page, layout);
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');

    await openSetup(page, 'Placement rules');
    const toggle = dialogs(page).getByRole('checkbox', { name: /^Smaller things on larger ones/ });
    await expect(toggle).toBeChecked();
    await toggle.click();
    const ask = dialogs(page).last();
    await expect(ask).toContainText('creates 2 problems');
    // a rule is chosen, not measured: the advice says what happens, and nothing about re-measuring
    await expect(ask).toContainText('Nothing is moved: each of these stays outlined in red until you take it apart, or change the rule back.');
    await expect(ask).not.toContainText('re-measured');
    await ask.getByRole('button', { name: 'Apply anyway' }).click();
    await expect(toggle).not.toBeChecked();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(problems(page)).toHaveText([
      'Unit 1 › Tier 3, column 1: the S1L bin stands on the S22L bin, but this layout stacks only identical bins, and does not put smaller things on larger ones. Take it off, or switch "Smaller things on larger ones" back on in Setup → Placement rules.',
      'Unit 1 › Tier 3, column 2: the "Lamp" stands on the 4243 bin, but this layout does not put smaller things on larger ones. Take it off, or switch "Smaller things on larger ones" back on in Setup → Placement rules.',
    ]);
    await expectSaved(page, (l) => {
      expect(l.settings.freeStack).toBe(false);
      expect(tier3(l).columns).toEqual(tier3(layout).columns);
    });

    await openSetup(page, 'Placement rules');
    await dialogs(page).getByRole('checkbox', { name: /^Smaller things on larger ones/ }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  });
});

/** A column as version 5 wrote it: a stack of `bins` or of `items`, turned as a whole, with no place front to back. */
const old = (c: Column) => {
  const things = c.things.map(({ kind: _kind, turned: _turned, ...t }) => t);
  return { id: c.id, kind: c.things[0].kind === 'bin' ? 'stack' : 'item', x: c.x, ...(c.things[0].turned ? { turned: true } : {}), [c.things[0].kind === 'bin' ? 'bins' : 'items']: things };
};
/** A layout of today as version 5 wrote it. */
function asVersion5(l: Layout): unknown {
  const { freeStack: _free, ...settings } = l.settings;
  return { ...l, version: 5, settings, units: l.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => ({ ...s, columns: s.columns.map(old) })) })), holding: l.holding.map(old) };
}

/** Every column, where it stands and what it holds. */
const where = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding].map((c) => [c.id, c.x, c.z, c.things.map((t) => [t.kind, t.id, t.ref, t.label])]);

test('a refusal said again while it is still on screen is shown once, and stays up', async ({ page }) => {
  await openWith(page, room([[0, 0, [bin('samla-5l')]]]));
  await stageBins(page).first().click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('f');
  await expect(toastText(page)).toHaveText(['It is at the front edge already.']);
});

test('a layout the version before saved opens as it was: nothing moves, nothing is said, and the text before is kept', async ({ page }) => {
  const v5 = asVersion5(DEMO) as Layout;
  await openWith(page, v5, undefined, DEMO_BINS);
  await expect(page.locator('.rail-problems')).toContainText('Everything fits');
  await expect(page.getByRole('status').filter({ hasText: /version|upgrade|Got it/i })).toHaveCount(0);
  await expectSaved(page, (l) => {
    expect(l.version).toBe(6);
    expect(l.settings).toEqual({ ...DEMO.settings, freeStack: true });
    // the same columns in the same places, at the front, with the same things in the same order
    expect(where(l)).toEqual(where(DEMO));
  });
  const kept = await page.evaluate((key) => localStorage.getItem(key + '.before-v6'), STORE_KEY);
  expect(JSON.parse(kept!)).toEqual({ activeId: DEMO.id, layouts: [v5] });
});
