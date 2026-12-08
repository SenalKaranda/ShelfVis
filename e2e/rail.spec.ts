/**
 * The left rail as one scrolling column: the room map, Problems, ADD and CUSTOM, each under a
 * heading that stays at the top while its part is in view and that folds it; and the search box
 * at the top of ADD, which narrows ADD and CUSTOM together.
 */
import type { Page } from '@playwright/test';
import { binTypes } from '../src/model/bins';
import { itemsOf, isItem, validateLayout } from '../src/model/rules';
import { sized } from '../src/model/sized';
import type { Layout } from '../src/model/types';
import {
  addCard, addCards, addGroup, centre, customPanel, DEMO, DEMO_BINS, dragTo, expect, expectSaved, expectShelf, gotoShelf, LIBRARY_KEY, openWith, railSearch, SHELF, showGroup, stageBins, stageColumns, test, toastText, TOTE,
} from './helpers';

const MONITOR = { id: 't-monitor', label: 'Dell 27in monitor', w: 24, d: 8, h: 16, color: '#0d9488' };
const MINE = Array.from({ length: 6 }, (_, i) => ({ ...TOTE, id: `mb-${i}`, code: `T${i + 1}`, name: `Tote ${i + 1}`, w: 10 + i }));
const THINGS = Array.from({ length: 6 }, (_, i) => ({ ...MONITOR, id: `t-${i}`, label: `Thing ${'ABCDEF'[i]}`, w: 20 + i }));
const BINS = { ...DEMO_BINS, mine: MINE };

const rail = (page: Page) => page.locator('.rail');
const problems = (page: Page) => rail(page).getByRole('region', { name: 'Problems' });
const place = (page: Page, label: string) => customPanel(page).getByRole('button', { name: new RegExp(`^Place ${label}:`) });
const codes = (page: Page) => addCards(page).locator('.bin-card-code');

/** The demo room with shelves lowered until exactly 18 things are wrong. */
function eighteenProblems(): Layout {
  const l = structuredClone(DEMO);
  const count = () => validateLayout(sized(l, binTypes(BINS))).filter((p) => p.level === 'error').length;
  // Unit 1 › Top, Tier 3 and Tier 1 at 6": everything on them is too tall (14 things)
  for (const s of [l.units[0].shelves[0], l.units[0].shelves[1], l.units[0].shelves[3]]) s.h = 6;
  // then two more shelves, each only as low as it takes to reach the number
  const lower = (shelf: Layout['units'][number]['shelves'][number], until: number) => {
    while (count() < until && shelf.h > 1) shelf.h -= 0.25;
  };
  lower(l.units[1].shelves[1], 15);
  lower(l.units[0].shelves[2], 18);
  if (count() !== 18) throw new Error(`expected 18 problems, got ${count()}`);
  return l;
}

/** The acceptance case: all four lines unfolded, 18 problems, 6 bin sizes and 6 saved items under CUSTOM. */
async function openFull(page: Page, theme: 'light' | 'dark' = 'light') {
  await openWith(page, eighteenProblems(), undefined, BINS);
  await page.evaluate(([key, lib, t]) => {
    localStorage.setItem(key, JSON.stringify(lib));
    localStorage.setItem('shelfvis.theme', t);
  }, [LIBRARY_KEY, THINGS, theme] as const);
  await page.reload();
  await expect(customPanel(page).locator('.custom-row')).toHaveCount(12);
}

/** The elements inside the rail that scroll by themselves. There should be none. */
const innerScrollers = (page: Page) =>
  rail(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('*')].filter((x) => /auto|scroll/.test(getComputedStyle(x).overflowY) && x.scrollHeight > x.clientHeight + 1).map((x) => x.className));

/** Whether what is at the middle of the element is the element: nothing (a heading that stays put) is over it. */
const uncovered = (target: ReturnType<typeof addCard>) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!at && (at === el || el.contains(at));
  });

test.describe('one scrolling column', () => {
  for (const size of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
    test(`with everything in it, the rail is the only thing that scrolls and every size can be reached, at ${size.width} × ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openFull(page);
      await expect(rail(page).locator('.rail-head .pill-err')).toHaveText('18');
      await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);

      // the rail is as tall as the window allows, and it is what scrolls: nothing inside it does
      expect(await rail(page).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollHeight > el.clientHeight)).toBe(true);
      expect(await innerScrollers(page)).toEqual([]);
      // so no part is squeezed: each is as tall as what is in it
      for (const part of ['.rail-map', '.rail-problems', '.rail-add', '.rail-custom']) {
        expect(await rail(page).locator(part).evaluate((el) => el.scrollHeight - el.clientHeight), part).toBeLessThanOrEqual(1);
      }

      // every card under ADD and every row under CUSTOM comes into view whole, with nothing over it
      const all = await addCards(page).count();
      expect(all).toBeGreaterThan(40);
      for (let i = 0; i < all; i++) {
        const card = addCards(page).nth(i);
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeInViewport({ ratio: 0.99 });
        expect(await uncovered(card), `ADD card ${i}`).toBe(true);
      }
      const rows = customPanel(page).locator('.custom-card');
      await expect(rows).toHaveCount(12);
      for (let i = 0; i < 12; i++) {
        await rows.nth(i).scrollIntoViewIfNeeded();
        await expect(rows.nth(i)).toBeInViewport({ ratio: 0.99 });
        expect(await uncovered(rows.nth(i)), `CUSTOM row ${i}`).toBe(true);
      }
    });
  }

  test('the heading of the part in view stays at the top; a line’s heading stays under ADD’s', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFull(page);
    const top = (await rail(page).boundingBox())!.y;
    // in the middle of the Sterilite sizes: ADD's heading and search box, then "Sterilite", are at the top
    await addCard(page, '1753').scrollIntoViewIfNeeded();
    await rail(page).evaluate((el) => el.scrollBy({ top: 120, behavior: 'instant' }));
    const addTitle = rail(page).locator('.rail-add .rail-title');
    expect(Math.abs((await addTitle.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
    await expect(railSearch(page)).toBeInViewport({ ratio: 1 });
    const line = addGroup(page, 'Sterilite').locator('.add-group-title');
    await expect(line).toBeInViewport({ ratio: 1 });
    expect((await line.boundingBox())!.y).toBeGreaterThanOrEqual((await railSearch(page).boundingBox())!.y + 20);
    expect(await uncovered(line)).toBe(true);

    // at the bottom: CUSTOM's heading, with "New", has taken its place
    await rail(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
    const customTitle = customPanel(page).locator('.rail-title');
    await expect(customTitle).toBeInViewport({ ratio: 1 });
    await expect(place(page, 'Thing F')).toBeInViewport({ ratio: 1 });
    // "New" opens its list here too, all of it on the page
    await customPanel(page).getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'New' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  });

  test('each part folds under its heading and comes back; that is remembered', async ({ page }) => {
    await openFull(page);
    await gotoShelf(page, SHELF.U3_T2);
    const fold = (name: RegExp | string) => rail(page).locator('.rail-title').getByRole('button', { name });
    await fold('Add').click();
    await expect(fold('Add')).toHaveAttribute('aria-expanded', 'false');
    await expect(addCards(page)).toHaveCount(0);
    await expect(railSearch(page)).toHaveCount(0);
    await fold('Custom').click();
    await expect(customPanel(page).locator('.custom-row')).toHaveCount(0);
    // folded, CUSTOM says how many it has, and "New" is still there
    await expect(customPanel(page).locator('.rail-title')).toContainText('12');
    await expect(customPanel(page).getByRole('button', { name: 'New', exact: true })).toBeVisible();
    await page.reload();
    await expect(fold('Add')).toHaveAttribute('aria-expanded', 'false');
    await expect(fold('Custom')).toHaveAttribute('aria-expanded', 'false');
    await fold('Add').click();
    await fold('Custom').click();
    await expect(addCards(page).first()).toBeVisible();
    await expect(customPanel(page).locator('.custom-row')).toHaveCount(12);
    // the checklist, a line's own fold and the counts are what they were
    await expect(addCard(page, 'XL').locator('.bin-card-n')).toHaveText('9/6');
    await addGroup(page, 'AkroBins').locator('.add-group-toggle').click();
    await expect(addGroup(page, 'AkroBins').locator('.bin-card')).toHaveCount(0);
    await showGroup(page, /^Sterilite/, false);
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA']);
  });
});

test.describe('Problems', () => {
  test('says how many, lists the first five with "Show all", and folds away', async ({ page }) => {
    await openFull(page);
    const title = problems(page).locator('.rail-title');
    await expect(title).toHaveText('18 problems');
    await expect(problems(page).locator('.problems li')).toHaveCount(5);
    const more = problems(page).getByRole('button', { name: 'Show all 18 (and 1 warning)' });
    await more.click();
    // 18 things that do not fit, and one thing to know (more XL planned than owned)
    await expect(problems(page).locator('li.error')).toHaveCount(18);
    await expect(problems(page).locator('li.warning')).toHaveCount(1);
    await problems(page).getByRole('button', { name: 'Show the first 5 only' }).click();
    await expect(problems(page).locator('.problems li')).toHaveCount(5);

    // folded: the heading and its count stay, the list goes; it is remembered
    await title.getByRole('button').click();
    await expect(title).toHaveText('18 problems');
    await expect(problems(page).locator('.problems')).toHaveCount(0);
    await page.reload();
    await expect(problems(page).locator('.rail-title')).toHaveText('18 problems');
    await expect(problems(page).locator('.problems')).toHaveCount(0);
  });

  test('in a short window, the first two; "Show all" as before; the first five again once the window is tall', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFull(page);
    await expect(problems(page).locator('.problems li')).toHaveCount(2);
    await problems(page).getByRole('button', { name: 'Show all 18 (and 1 warning)' }).click();
    await expect(problems(page).locator('.problems li')).toHaveCount(19);
    await problems(page).getByRole('button', { name: 'Show the first 2 only' }).click();
    await expect(problems(page).locator('.problems li')).toHaveCount(2);
    // ADD starts within the window
    const add = (await page.locator('.rail-add').boundingBox())!;
    expect(add.y).toBeLessThan(800);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(problems(page).locator('.problems li')).toHaveCount(5);
    await expect(problems(page).getByRole('button', { name: 'Show all 18 (and 1 warning)' })).toBeVisible();
  });

  test('the count in the rail, the one over the shelf and a problem’s own link open the list, bring it into view and flash it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFull(page);
    await problems(page).locator('.rail-title').getByRole('button').click();
    await expect(problems(page).locator('.problems')).toHaveCount(0);
    // from the bottom of the rail, where Problems is far out of view
    await rail(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
    await expect(problems(page).locator('.rail-title')).not.toBeInViewport();
    await page.locator('.stage-meta').getByRole('button', { name: /^\d+ problems?$/ }).click();
    // a short window: the first two
    await expect(problems(page).locator('.problems li')).toHaveCount(2);
    await expect(problems(page)).toHaveClass(/flash/);
    await expect(problems(page).locator('.rail-title')).toBeInViewport({ ratio: 1 });
    await expect(problems(page).locator('.problems li').first()).toBeInViewport({ ratio: 1 });

    // folded again, and from the count at the top of the rail
    await problems(page).locator('.rail-title').getByRole('button').click();
    await rail(page).getByRole('button', { name: '18 problems: show them' }).click();
    await expect(problems(page).locator('.problems li')).toHaveCount(2);
    await expect(problems(page)).toHaveClass(/flash/);
    // a problem still selects what it is about, on its own shelf
    await problems(page).getByRole('button', { name: 'Show all 18 (and 1 warning)' }).click();
    await problems(page).locator('li.error button').nth(3).click();
    await expectShelf(page, 'Unit 1', 'T3');
  });
});

test.describe('the search box over ADD and CUSTOM', () => {
  test('A puts the cursor in it; it finds by code, by name and by size, in ADD and CUSTOM together; Esc clears it', async ({ page }) => {
    await openFull(page);
    await gotoShelf(page, SHELF.U3_T2);
    await page.keyboard.press('a');
    await expect(railSearch(page)).toBeFocused();
    // typing an "a" there is typing
    await page.keyboard.type('akro 3023');
    await expect(railSearch(page)).toHaveValue('akro 3023');
    await expect(codes(page)).toHaveText(['30230', '30234', '30235', '30239']);
    await expect(addGroup(page, 'AkroBins').locator('.add-group-count')).toHaveText('4 of 12');
    await expect(customPanel(page).locator('.custom-found')).toContainText('Nothing here matches “akro 3023”.');
    await expect(customPanel(page).locator('.custom-row')).toHaveCount(0);

    // by name: a line's name finds its sizes; a saved item's name finds it, and a bin size of one's own by its name
    await railSearch(page).fill('samla');
    await expect(codes(page)).toHaveCount(8);
    await railSearch(page).fill('thing c');
    await expect(codes(page)).toHaveCount(0);
    await expect(rail(page).locator('.rail-add')).toContainText('No built-in size matches “thing c”.');
    await expect(customPanel(page).locator('.custom-name')).toHaveText(['Thing C']);
    await expect(customPanel(page).locator('.custom-found')).toContainText('1 of 12 match “thing c”.');
    await railSearch(page).fill('tote 6');
    await expect(customPanel(page).locator('.bin-card-code')).toHaveText(['T6']);

    // by size, as it is shown: both lists at once, however the × is typed
    await railSearch(page).fill('11 x 21.25');
    await expect(customPanel(page).locator('.bin-card-code')).toHaveText(['T2']);
    await railSearch(page).fill('22x8x16');
    await expect(customPanel(page).locator('.custom-name')).toHaveText(['Thing C']);
    await railSearch(page).fill('readyspace 16.5x14.75');
    await expect(codes(page)).toHaveText(['XL']);

    // what is found is used as ever: a click adds it to the shelf in view
    await addCard(page, 'XL').click();
    await expect(stageBins(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Esc in the box empties it first; everything is listed again
    await page.keyboard.press('a');
    await expect(railSearch(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(railSearch(page)).toHaveValue('');
    await expect(railSearch(page)).toBeFocused();
    await expect(customPanel(page).locator('.custom-row')).toHaveCount(12);
    await expect(codes(page).first()).toHaveText('XL');
    await page.keyboard.press('Escape');
    await expect(railSearch(page)).not.toBeFocused();
    // "Clear" under CUSTOM does the same from down there
    await railSearch(page).fill('thing');
    await customPanel(page).getByRole('button', { name: 'Clear' }).click();
    await expect(railSearch(page)).toHaveValue('');
  });

  test('sizes are found in the unit in use', async ({ page }) => {
    await openFull(page);
    await railSearch(page).fill('41.9x37.5');
    await expect(codes(page)).toHaveCount(0);
    await page.locator('.topbar').getByRole('radiogroup', { name: 'Units' }).getByText('cm', { exact: true }).click();
    // the two sizes with that footprint
    await expect(codes(page)).toHaveText(['XL', '30250']);
    await railSearch(page).fill('16.5x14.75');
    await expect(codes(page)).toHaveCount(0);
  });

  test('what it finds in a line that is not ticked is never hidden silently; a folded line shows what was found', async ({ page }) => {
    await openFull(page);
    await gotoShelf(page, SHELF.U3_T2);
    await showGroup(page, /^AkroBins/, false);
    await showGroup(page, /^Sterilite/, false);
    await addGroup(page, 'IKEA SAMLA').locator('.add-group-toggle').click();
    await expect(addGroup(page, 'IKEA SAMLA').locator('.bin-card')).toHaveCount(0);

    // "11x": two AkroBins (a line not ticked) and an IKEA box (a line that is folded)
    await railSearch(page).fill('11x');
    const found = await codes(page).allTextContents();
    expect(found).toContain('S5L');
    const note = rail(page).locator('.add-hidden');
    await expect(note).toContainText(/^\d+ more in hidden lines \(AkroBins\)\./);
    const hidden = Number((await note.textContent())!.match(/^(\d+)/)![1]);
    expect(hidden).toBeGreaterThan(1);
    await expect(addGroup(page, 'AkroBins')).toHaveCount(0);

    await note.getByRole('button', { name: 'Show them' }).click();
    await expect(addGroup(page, 'AkroBins').locator('.add-group-off')).toHaveText('not ticked');
    await expect(addGroup(page, 'Sterilite')).toHaveCount(0);
    await expect(codes(page)).toHaveCount(found.length + hidden);
    await expect(note).toContainText(`Showing ${hidden} from lines that are not ticked.`);
    // one of them is used like any other, and the checklist is as it was
    await addCard(page, '30235').click();
    await expect(stageBins(page)).toHaveCount(1);
    await note.getByRole('button', { name: 'Hide them' }).click();
    await expect(addGroup(page, 'AkroBins')).toHaveCount(0);

    // the search over, the lines are as they were: two not ticked, one folded
    await railSearch(page).fill('');
    await expect(page.locator('.add-group-name')).toHaveText(['ReadySpace', 'IKEA SAMLA']);
    await expect(addGroup(page, 'IKEA SAMLA').locator('.bin-card')).toHaveCount(0);
    await expect(rail(page).locator('.add-hidden')).toHaveCount(0);
  });
});

test.describe('dragging out of a scrolled rail', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFull(page);
    await gotoShelf(page, SHELF.U3_T2);
  });

  test('a card far down ADD and a row at the bottom of CUSTOM go to the shelf, the depth strip and holding', async ({ page }) => {
    const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
    // a Sterilite box, from the middle of the rail
    await dragTo(page, await centre(addCard(page, '1753')), { x: front.x + front.width * 0.3, y: front.y + front.height - 30 });
    await expect(page.locator('.drag-ghost')).toContainText('1753');
    await page.mouse.up();
    await expect(stageBins(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // a saved item, from the very bottom
    await dragTo(page, await centre(place(page, 'Thing F')), { x: front.x + front.width * 0.7, y: front.y + front.height - 30 });
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(2);
    await page.keyboard.press('Escape');
    // a bin size of one's own onto the plan, in the room left of the 1753 (the plan pushes nothing aside:
    // the box is 10" wide, and 12.5" is free at the left end of this 70" shelf)
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    const strip = (await page.locator('.stage-host [data-depth-strip]').boundingBox())!;
    await dragTo(page, await centre(addCard(page, 'T1')), { x: strip.x + strip.width * (6.25 / 70), y: strip.y + strip.height / 2 });
    await expect(page.locator('.drag-ghost')).not.toHaveClass(/bad/);
    await page.mouse.up();
    await expect(stageColumns(page)).toHaveCount(3);
    await page.keyboard.press('Escape');
    // and into holding
    const held = page.locator('.hold-card');
    const before = await held.count();
    await dragTo(page, await centre(place(page, 'Thing E')), await centre(page.locator('[data-hold-zone]')));
    await page.mouse.up();
    await expect(held).toHaveCount(before + 1);
  });

  test('held at the top of the rail it scrolls the rail back to the room map, where it can be dropped on a shelf', async ({ page }) => {
    const row = place(page, 'Thing F');
    const from = await centre(row);
    await expect(page.locator('[data-mini-shelf]').nth(SHELF.U4_T1)).not.toBeInViewport();
    const box = (await rail(page).boundingBox())!;
    // up to the top edge of the rail, and held there
    await dragTo(page, from, { x: from.x, y: box.y + 20 });
    await expect.poll(() => rail(page).evaluate((el) => el.scrollTop)).toBe(0);
    const shelf = page.locator('[data-mini-shelf]').nth(SHELF.U4_T1);
    await expect(shelf).toBeInViewport({ ratio: 1 });
    const to = await centre(shelf);
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    await expect(toastText(page).last()).toHaveText('Added to Unit 4 › Tier 1');
    await expectSaved(page, (l) => expect(l.units[3].shelves[3].columns.map((c) => isItem(c.things[0]) && itemsOf(c)[0].label)).toEqual(['Thing F']));
    await expectShelf(page, 'Unit 3', 'T2');
  });
});
