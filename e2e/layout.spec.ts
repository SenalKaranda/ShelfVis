/**
 * The readability and layout rules: how big the shelf is drawn, that every
 * label on it can be read, and that nothing which opens or closes around the
 * drawing changes its size.
 */
import type { Page } from '@playwright/test';
import type { Layout } from '../src/model/types';
import {
  centre, DEMO, depthStrip, depthToggle, dialogs, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, openSetup, openShelfSettings, openWith, pxPerInch,
  SHELF, shelfSettings, stageBins, stageColumns, test, toastText,
} from './helpers';

/** The smallest laptop the app is laid out for, and the usual one. */
const LAPTOPS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
];
/** No text on the shelf drawing may be smaller than this (CSS px). */
const MIN_TEXT = 10;

const svg = (page: Page) => page.locator('.stage-host svg');
const bin = (page: Page, label: string) => stageBins(page).filter({ hasText: label });
const rail = (page: Page) => page.locator('.rail');

/** Every piece of text on the stage as it is drawn: its string and its height in CSS px. */
function stageText(page: Page): Promise<Array<{ text: string; px: number }>> {
  return svg(page).evaluate((root) => {
    const scale = (root as SVGSVGElement).getScreenCTM()!.a;
    return [...root.querySelectorAll('text')].map((t) => ({ text: t.textContent ?? '', px: parseFloat(getComputedStyle(t).fontSize) * scale }));
  });
}

/** How many of the bins on the stage carry a label that can be read. */
function labelledBins(page: Page): Promise<number> {
  return svg(page).evaluate((root, min) => {
    const scale = (root as SVGSVGElement).getScreenCTM()!.a;
    return [...root.querySelectorAll('[data-bin-id]')].filter((b) =>
      [...b.querySelectorAll('text')].some((t) => (t.textContent ?? '').trim() && parseFloat(getComputedStyle(t).fontSize) * scale >= min - 0.01),
    ).length;
  }, MIN_TEXT);
}

/** The demo room with one thing changed. */
function demoWith(change: (l: Layout) => void): Layout {
  const l = structuredClone(DEMO);
  change(l);
  return l;
}

for (const viewport of LAPTOPS) {
  test.describe(`on a ${viewport.width} × ${viewport.height} screen`, () => {
    test.use({ viewport });
    test.beforeEach(({ page }) => openWith(page));

    test('no text on any shelf is under 10 px at Fit, with the depth strip and with something selected', async ({ page }) => {
      const shelves = [SHELF.U1_TOP, SHELF.U1_T3, SHELF.U1_T2, SHELF.U1_T1, SHELF.U2_T3, SHELF.U2_T2];
      for (const depth of [false, true]) {
        if (depth) await depthToggle(page).click();
        for (const shelf of shelves) {
          await gotoShelf(page, shelf);
          await expect(page.locator('.zoom-val')).toHaveText('Fit');
          const texts = await stageText(page);
          expect(texts.length).toBeGreaterThan(0);
          expect(texts.filter((t) => t.px < MIN_TEXT - 0.01), `shelf ${shelf}, depth strip ${depth ? 'on' : 'off'}`).toEqual([]);
        }
      }
      await gotoShelf(page, SHELF.U1_T2);
      await stageBins(page).first().click();
      await expect(inspector(page)).toBeVisible();
      expect((await stageText(page)).filter((t) => t.px < MIN_TEXT - 0.01)).toEqual([]);
    });

    test('all twenty small bins on Unit 1 › Tier 2 show a readable label, and both flat laptops are named', async ({ page }) => {
      await gotoShelf(page, SHELF.U1_T2);
      await expect(stageBins(page)).toHaveCount(20);
      expect(await labelledBins(page)).toBe(20);
      await expect(stageColumns(page).filter({ hasText: 'Work laptop' })).toHaveCount(1);
      await expect(stageColumns(page).filter({ hasText: 'Spare laptop' })).toHaveCount(1);
      // the shelf is drawn at least half as large again as it used to be (8.6 and 10.6 px per inch)
      expect(await pxPerInch(page)).toBeGreaterThan(viewport.width === 1280 ? 13.5 : 15.5);
    });

    test('selecting and deselecting never rescale or move the drawing', async ({ page }) => {
      await gotoShelf(page, SHELF.U1_T2);
      const before = await svg(page).boundingBox();
      const scale = await pxPerInch(page);

      await bin(page, 'M2').click(); // far left: in plain view, so nothing needs to scroll either
      await expect(inspector(page)).toBeVisible();
      expect(await svg(page).boundingBox()).toEqual(before);
      expect(await pxPerInch(page)).toBe(scale);

      await page.keyboard.press('Escape');
      await expect(inspector(page)).toBeHidden();
      expect(await svg(page).boundingBox()).toEqual(before);

      // something under where the inspector opens: the drawing slides, at the same size
      await bin(page, 'HDMI').click();
      await expect(inspector(page)).toBeVisible();
      await expect(async () => {
        const now = await svg(page).boundingBox();
        expect(now!.x).toBeLessThan(before!.x);
        expect([now!.width, now!.height, now!.y]).toEqual([before!.width, before!.height, before!.y]);
      }).toPass();
      expect(await pxPerInch(page)).toBe(scale);
      // …and back where it was once the inspector closes
      await page.keyboard.press('Escape');
      await expect(async () => expect(await svg(page).boundingBox()).toEqual(before)).toPass();
    });

    test('whatever is selected is never left under the inspector', async ({ page }) => {
      await gotoShelf(page, SHELF.U1_T3);
      for (const label of ['Spare keys', 'Speakers', 'Network gear', 'USB sticks']) {
        await bin(page, label).click();
        await expect(inspector(page).locator('.title-input')).toHaveValue(label);
        await expect(async () => {
          const b = (await bin(page, label).boundingBox())!;
          const panel = (await inspector(page).boundingBox())!;
          const stage = (await page.locator('.stage-scroll').boundingBox())!;
          expect(b.x + b.width).toBeLessThanOrEqual(panel.x);
          expect(b.x).toBeGreaterThanOrEqual(stage.x);
        }).toPass();
      }
    });
  });
}

test.describe('the inspector drawer', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('is closed until something is selected, and the shelf has the whole width', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T2);
    await expect(inspector(page)).toBeHidden();
    const stage = (await page.locator('.stage-scroll').boundingBox())!;
    const drawing = (await svg(page).boundingBox())!;
    expect(drawing.width).toBeGreaterThan(stage.width - 40);
  });

  test('a double-click on a bin that then slides out from under the inspector still opens that bin', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3);
    await bin(page, 'USB sticks').dblclick();
    await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
    await expect(inspector(page).locator('.title-input')).toHaveValue('USB sticks');
  });

  test('steps aside during a drag, so the far end of the shelf can be dropped on', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    await bin(page, 'Paper').click();
    await expect(inspector(page)).toBeVisible();
    const panel = (await inspector(page).boundingBox())!;
    const from = await centre(bin(page, 'Paper'));
    // onto the part of the shelf the inspector was covering
    await dragTo(page, from, { x: panel.x + panel.width / 2, y: from.y });
    await expect(inspector(page)).toHaveCSS('pointer-events', 'none');
    await expect(page.locator('.drag-ghost')).toHaveClass(/ok/);
    await page.mouse.up();
    await expectSaved(page, (l) => expect(l.units[1].shelves[1].columns.some((c) => c.x > 40)).toBe(true));
    // it is selected where it landed, and in sight
    await expect(inspector(page).locator('.title-input')).toHaveValue('Paper');
    await expect(async () => {
      const b = (await bin(page, 'Paper').boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual((await inspector(page).boundingBox())!.x);
    }).toPass();
  });
});

test.describe('the depth strip', () => {
  test('is off by default, also for someone who had the old top-down view on', async ({ page }) => {
    await openWith(page);
    // what the previous version saved while "Front + top-down" was selected
    await page.evaluate(() => localStorage.setItem('shelfvis.view', JSON.stringify({ shelfId: null, mode: 'plan' })));
    await page.reload();
    await expect(svg(page)).toBeVisible();
    await expect(depthStrip(page)).toHaveCount(0);
    await expect(depthToggle(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('once switched on it stays on after a reload, and off again once switched off', async ({ page }) => {
    await openWith(page);
    await depthToggle(page).click();
    await expect(depthStrip(page)).toHaveCount(1);
    await page.reload();
    await expect(depthStrip(page)).toHaveCount(1);
    await expect(depthToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await depthToggle(page).click();
    await page.reload();
    await expect(svg(page)).toBeVisible();
    await expect(depthStrip(page)).toHaveCount(0);
  });

  test('sits above the shelf, in line with it; clicking a bar selects its column', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T2);
    const front = svg(page).locator('[data-front]');
    const without = (await front.boundingBox())!;
    await depthToggle(page).click();
    const strip = (await depthStrip(page).boundingBox())!;
    const shelf = (await front.boundingBox())!;
    const ruler = (await svg(page).locator('[data-ruler]').boundingBox())!;
    // top to bottom: the strip, the shelf, the ruler
    expect(strip.y + strip.height).toBeLessThanOrEqual(shelf.y);
    expect(shelf.y - (strip.y + strip.height)).toBeLessThan(40);
    expect(ruler.y).toBeGreaterThanOrEqual(shelf.y + shelf.height);
    // each bar is straight above the thing it stands for
    const bars = depthStrip(page).locator('[data-depth-col]');
    for (const i of [0, 4, 6]) {
      const bar = (await bars.nth(i).locator('rect').first().boundingBox())!;
      const column = (await stageColumns(page).nth(i).locator('rect').first().boundingBox())!;
      expect(Math.abs(bar.x - column.x)).toBeLessThan(1.5);
      expect(bar.y + bar.height).toBeLessThanOrEqual(shelf.y);
    }
    // the shelf is drawn the same width with the strip as without it
    expect(Math.abs(shelf.width - without.width)).toBeLessThan(shelf.width * 0.12);

    // a bar is a way to select its column, not something to drag
    await bars.nth(4).locator('rect').first().click();
    await expect(inspector(page).locator('.title-input')).toHaveValue('Work laptop');
    await page.keyboard.press('Escape');
    await bars.nth(6).locator('rect').first().click();
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T2-C7');
    // the space between the strip's caption and the top of the window is nothing: a click there deselects
    await page.mouse.click(strip.x + strip.width / 2, strip.y - 14);
    await expect(inspector(page)).toBeHidden();
  });

  test('has one bar per column with its depth, keeps its height when zoomed, and marks what is too deep', async ({ page }) => {
    // Unit 1 › Tier 2 made 9" deep: the two laptops (10") and the MW stack (11") stick out the back.
    await openWith(page, demoWith((l) => { l.units[0].shelves[2].d = 9; }));
    await gotoShelf(page, SHELF.U1_T2);
    await depthToggle(page).click();
    const bars = depthStrip(page).locator('[data-depth-col]');
    await expect(bars).toHaveCount(7);
    await expect(bars.first()).toContainText('7″');
    await expect(depthStrip(page).locator('[data-too-deep]')).toHaveCount(3);
    await expect(depthStrip(page).locator('[data-too-deep]').first().locator('title')).toHaveText('Work laptop: 10″ deep — 1″ too deep for this shelf');
    await expect(bars.first().locator('title')).toHaveText('S ×5: 7″ deep — 2″ left behind it');

    // the full depth of the shelf is always the same few px tall
    const height = async () => (await depthStrip(page).locator('[data-too-deep] rect').first().boundingBox())!.height;
    const atFit = await height();
    expect(atFit).toBeGreaterThanOrEqual(40);
    expect(atFit).toBeLessThanOrEqual(58);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.zoom-val')).toHaveText('150%');
    expect(Math.abs((await height()) - atFit)).toBeLessThan(1);
  });

  test('is a place to drop: the bin lands on the floor at that point', async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U2_T3);
    await depthToggle(page).click();
    const strip = (await depthStrip(page).boundingBox())!;
    const scale = await pxPerInch(page);
    const frame = (await svg(page).boundingBox())!;
    // 50" along the shelf, in the strip
    await dragTo(page, await centre(page.getByRole('button', { name: /^Add L bin/ })), { x: frame.x + 50 * scale, y: strip.y + strip.height - 10 });
    await expect(page.locator('.drag-ghost')).toHaveClass(/ok/);
    await expect(page.locator('.drag-ghost')).toContainText('from the left');
    await page.mouse.up();
    await expectSaved(page, (l) => {
      const added = l.units[1].shelves[1].columns.find((c) => c.kind === 'stack' && c.typeId === 'bt-l');
      expect(added?.x).toBeGreaterThan(40);
      expect(added?.x).toBeLessThan(52);
    });
    // over a stack of the same kind, the strip means "on top of it": the MT "Paper" at 16.75"
    const paper = (await depthStrip(page).locator('[data-depth-col]').nth(1).boundingBox())!;
    await dragTo(page, await centre(page.getByRole('button', { name: /^Add MT bin/ })), { x: paper.x + paper.width / 2, y: paper.y + paper.height / 2 });
    await expect(page.locator('.drag-ghost')).toContainText('Stack it here');
    await page.mouse.up();
    await expectSaved(page, (l) => {
      const stack = l.units[1].shelves[1].columns.find((c) => c.kind === 'stack' && c.typeId === 'bt-mt');
      expect(stack?.kind === 'stack' && stack.bins.length).toBe(2);
    });
  });
});

/**
 * What is at the centre of the visible stage (the scrolling area less the strip the inspector covers):
 * inches from the shelf's left end and up from its floor, with the scale and how far it can scroll.
 */
function stageCentre(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector('.stage-scroll')!;
    const drawing = document.querySelector<SVGSVGElement>('.stage-host svg')!;
    const view = el.getBoundingClientRect();
    const covered = parseFloat(getComputedStyle(el.firstElementChild!).paddingRight) || 0;
    const front = drawing.querySelector('[data-front]')!.getBoundingClientRect();
    const scale = drawing.getScreenCTM()!.a;
    return {
      x: (view.left + (el.clientWidth - covered) / 2 - front.left) / scale,
      y: (front.bottom - (view.top + el.clientHeight / 2)) / scale,
      px: { x: view.left + (el.clientWidth - covered) / 2, y: view.top + el.clientHeight / 2 },
      scale,
      room: { x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight },
    };
  });
}

const zoomIn = (page: Page) => page.getByRole('button', { name: 'Zoom in' }).click();
const zoomOut = (page: Page) => page.getByRole('button', { name: 'Zoom out' }).click();
const level = (page: Page) => page.locator('.zoom-val');
/** Within a quarter of an inch of the shelf: 4 to 10 px, depending on the zoom. */
const NEAR = 0.25;

test.describe('zooming', () => {
  // a low window, so that the shelf is taller than the stage from 200% up and there is something to hold up and down
  test.use({ viewport: { width: 1280, height: 600 } });
  test.beforeEach(async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T2);
  });

  test('every step keeps the point in the middle of the stage where it is, in and out and back to Fit', async ({ page }) => {
    const fit = await stageCentre(page);
    expect(Math.abs(fit.x - 35)).toBeLessThan(NEAR); // at Fit the 70" shelf is centred
    for (const text of ['150%', '200%', '300%']) {
      await zoomIn(page);
      await expect(level(page)).toHaveText(text);
      const now = await stageCentre(page);
      expect(now.scale).toBeGreaterThan(fit.scale * 1.4);
      expect(Math.abs(now.x - fit.x), `${text}: across`).toBeLessThan(NEAR);
    }
    // somewhere off-centre, both ways
    await page.locator('.stage-scroll').evaluate((el) => el.scrollBy({ left: 430, top: -60, behavior: 'instant' }));
    const off = await stageCentre(page);
    expect(off.x).toBeGreaterThan(fit.x + 8);
    expect(off.room.y).toBeGreaterThan(300);
    let vertical = true;
    for (const [step, text] of [[zoomOut, '200%'], [zoomIn, '300%'], [zoomOut, '200%'], [zoomOut, '150%'], [zoomIn, '200%']] as const) {
      await step(page);
      await expect(level(page)).toHaveText(text);
      const now = await stageCentre(page);
      expect(Math.abs(now.x - off.x), `${text}: across`).toBeLessThan(NEAR);
      // Up and down it holds while there is room to scroll that far: at 150% nearly the whole
      // height is in view, so from there on the drawing sits where its ends allow.
      if (text === '150%') vertical = false;
      if (vertical) expect(Math.abs(now.y - off.y), `${text}: up and down`).toBeLessThan(NEAR);
    }
    // the keyboard goes the same way (once focus is off the zoom buttons, which keep + and − for themselves)
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('+');
    await expect(level(page)).toHaveText('300%');
    expect(Math.abs((await stageCentre(page)).x - off.x)).toBeLessThan(NEAR);
    // Fit has nowhere to scroll: the whole shelf is in view again, centred
    await page.keyboard.press('0');
    await expect(level(page)).toHaveText('Fit');
    const back = await stageCentre(page);
    expect(back.room).toEqual({ x: 0, y: 0 });
    expect(Math.abs(back.x - fit.x)).toBeLessThan(NEAR);
    expect(back.scale).toBe(fit.scale);
  });

  test('with something selected on the shelf, zooming brings it to the middle of what the inspector leaves visible', async ({ page }) => {
    await bin(page, 'HDMI').click();
    await expect(inspector(page)).toBeVisible();
    for (const [step, text] of [[zoomIn, '150%'], [zoomIn, '200%'], [zoomIn, '300%'], [zoomOut, '200%'], [zoomOut, '150%']] as const) {
      await step(page);
      await expect(level(page)).toHaveText(text);
      await expect(async () => {
        const mid = (await stageCentre(page)).px;
        const at = await centre(bin(page, 'HDMI'));
        const panel = (await inspector(page).boundingBox())!;
        expect(mid.x).toBeLessThan(panel.x - 300); // the middle of the visible part, not of the whole stage
        expect(Math.abs(at.x - mid.x), `${text}: across`).toBeLessThan(3);
        // up and down as far as the drawing can scroll: at 300% it can, all the way
        if (text === '300%') expect(Math.abs(at.y - mid.y)).toBeLessThan(3);
      }).toPass();
    }
  });

  test('with the inspector open on something in holding, the middle of the visible part is what stays put', async ({ page }) => {
    await page.locator('.hold-card').first().click();
    await expect(inspector(page)).toBeVisible();
    await zoomIn(page);
    await zoomIn(page);
    await expect(level(page)).toHaveText('200%');
    await page.locator('.stage-scroll').evaluate((el) => el.scrollBy({ left: 300, top: 0, behavior: 'instant' }));
    const before = await stageCentre(page);
    expect(before.px.x).toBeLessThan((await inspector(page).boundingBox())!.x - 300);
    await zoomIn(page);
    await expect(level(page)).toHaveText('300%');
    expect(Math.abs((await stageCentre(page)).x - before.x)).toBeLessThan(NEAR);
    await zoomOut(page);
    await zoomOut(page);
    await expect(level(page)).toHaveText('150%');
    expect(Math.abs((await stageCentre(page)).x - before.x)).toBeLessThan(NEAR);
  });
});

test.describe('this shelf’s settings', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('the size in the header opens them, and a new width redraws the shelf', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T2);
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('70 × 22 × 17 in');
    await openShelfSettings(page);
    const width = shelfSettings(page).getByRole('textbox', { name: 'Width' });
    await expect(width).toHaveValue('70');
    await width.fill('48 1/2');
    await width.press('Enter');
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toHaveText('48.5 × 22 × 17 in');
    await expect(page.locator('.stage-meta')).toContainText('48.5″ free');
    await expectSaved(page, (l) => expect(l.units[1].shelves[2].w).toBe(48.5));

    await shelfSettings(page).getByRole('textbox', { name: 'Shelf name' }).fill('Cables');
    await expect(page.locator('.crumb-name')).toHaveText('Cables');
    // Esc closes it and gives focus back to the button
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(shelfSettings(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Shelf settings/ })).toBeFocused();
  });

  test('a size that no longer fits asks first, and the answer leaves the settings open', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3);
    await openShelfSettings(page);
    const height = shelfSettings(page).getByRole('textbox', { name: 'Clear height' });
    await height.fill('10');
    await height.press('Enter');
    await expect(dialogs(page).last()).toHaveAccessibleName('Changing shelf height creates 7 problems');
    await dialogs(page).last().getByRole('button', { name: 'Cancel' }).click();
    await expect(shelfSettings(page)).toBeVisible();
    await expect(height).toHaveValue('17');
  });

  test('"Open top" is offered for the top shelf of a unit only, here and in Rack setup', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_TOP);
    await openShelfSettings(page);
    const open = shelfSettings(page).getByRole('checkbox', { name: /Open top/ });
    await expect(open).toBeChecked();
    await page.keyboard.press('Escape');
    await gotoShelf(page, SHELF.U1_T2);
    await openShelfSettings(page);
    await expect(shelfSettings(page).getByRole('textbox', { name: 'Clear height' })).toBeVisible();
    await expect(open).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Rack setup: one checkbox per unit, in its first row
    await openSetup(page, 'Rack & shelves');
    const unit1 = dialogs(page).locator('.unit-card').first();
    await expect(unit1.getByRole('checkbox', { name: 'Open top' })).toHaveCount(1);
    await expect(unit1.locator('tbody tr').first().getByRole('checkbox', { name: 'Open top' })).toBeChecked();
    // moving the open top down closes it: it now has a shelf above it
    await unit1.locator('tbody tr').first().getByRole('button', { name: 'Move down' }).click();
    await expect(unit1.getByRole('checkbox', { name: 'Open top' })).not.toBeChecked();
    await expectSaved(page, (l) => expect(l.units[0].shelves.map((s) => [s.code, s.open])).toEqual([['T3', false], ['TOP', false], ['T2', false], ['T1', false]]));
  });

  test('a saved layout with an open shelf under another opens with it closed', async ({ page }) => {
    await openWith(page, demoWith((l) => { l.units[0].shelves[2].open = true; }));
    await gotoShelf(page, SHELF.U1_T2);
    await expect(svg(page)).not.toContainText('OPEN TOP');
    await gotoShelf(page, SHELF.U1_TOP);
    await expect(svg(page)).toContainText('OPEN TOP');
  });

  test('going to another shelf closes the settings; lining things up is not in here any more', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T2);
    await openShelfSettings(page);
    await expect(shelfSettings(page).getByRole('button', { name: 'Clear to holding' })).toBeVisible();
    await expect(shelfSettings(page).getByRole('button', { name: 'Push all left' })).toHaveCount(0);
    await gotoShelf(page, SHELF.U1_T1);
    await expect(shelfSettings(page)).toHaveCount(0);
  });
});

const alignGroup = (page: Page) => page.getByRole('group', { name: 'Line up everything on this shelf' });
/** Left edges of everything on Unit 1 › Tier 2, left to right. */
const lefts = (l: Layout) => [...l.units[0].shelves[2].columns].map((c) => c.x).sort((a, b) => a - b);

test.describe('lining up a shelf', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('the four buttons are in the stage header: left, center, right and spread, each one undo step', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T2);
    const before = lefts(DEMO);
    await expect(alignGroup(page).getByRole('button')).toHaveCount(4);
    // Unit 1 › Tier 2: four S stacks (4"), two laptops (14") and an MW stack (11") on 70", with a ¼" gap
    const expected: Array<[string, number[]]> = [
      ['Push all left', [0, 4.25, 8.5, 12.75, 17, 31.25, 45.5]],
      ['Center', [6.75, 11, 15.25, 19.5, 23.75, 38, 52.25]],
      ['Push all right', [13.5, 17.75, 22, 26.25, 30.5, 44.75, 59]],
      ['Spread evenly', [0, 6.5, 13, 19.5, 26, 42.5, 59]],
    ];
    for (const [name, xs] of expected) {
      const button = alignGroup(page).getByRole('button', { name });
      await expect(button).toHaveAttribute('title', new RegExp(`^${name}`));
      await button.click();
      await expectSaved(page, (l) => expect(lefts(l)).toEqual(xs));
      await page.keyboard.press('Control+z');
      await expectSaved(page, (l) => expect(lefts(l)).toEqual(before));
    }
    // nothing is selected by it, and the order along the shelf is the same
    await expect(inspector(page)).toBeHidden();
    await expect(page.locator('.rail .all-good')).toHaveText('Everything fits');
  });

  test('they are off on an empty shelf, and say why when the things cannot fit side by side', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T2);
    for (const button of await alignGroup(page).getByRole('button').all()) await expect(button).toBeDisabled();

    // Unit 2 › Tier 3 (two things, 27.5" of them) with a gap rule of 50": they no longer fit on 70"
    await openWith(page, demoWith((l) => { l.settings.gap = 50; }));
    await gotoShelf(page, SHELF.U2_T3);
    const saved = await page.evaluate(() => localStorage.getItem('shelfvis.v1'));
    await alignGroup(page).getByRole('button', { name: 'Spread evenly' }).click();
    await expect(toastText(page).last()).toContainText('but the shelf is 70" wide');
    expect(await page.evaluate(() => localStorage.getItem('shelfvis.v1'))).toBe(saved);
  });
});

test.describe('the rail', () => {
  test('lists every problem under the map; the count jumps to them and a problem selects its column', async ({ page }) => {
    // Unit 1 › Tier 3 lowered to 10": all seven stacks on it are too tall.
    await openWith(page, demoWith((l) => { l.units[0].shelves[1].h = 10; }));
    await expectShelf(page, 'Unit 1', 'TOP');
    const problems = rail(page).getByRole('region', { name: 'Problems' });
    await expect(problems.locator('li.error')).toHaveCount(7);
    await expect(problems.locator('li.warning')).toHaveText(['XL: plan uses 9 but you own 6 (need 3 more).']);
    await expect(rail(page).locator('.all-good')).toHaveCount(0);

    await rail(page).getByRole('button', { name: '7 problems: show them' }).click();
    await expect(problems).toHaveClass(/flash/);
    await expect(problems).toBeInViewport();

    // a problem on a shelf that is not open: it opens, with the stack selected
    await problems.locator('li.error button').nth(3).click();
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T3-C4');
    // the count for this shelf is in the header too, and leads to the same list
    await page.getByRole('button', { name: '7 problems', exact: true }).click();
    await expect(problems).toHaveClass(/flash/);
  });

  test('says so when everything fits, and counts each kind of bin once', async ({ page }) => {
    await openWith(page);
    await expect(rail(page).locator('.all-good')).toHaveText('Everything fits');
    const totals = rail(page).getByRole('region', { name: 'Bins in the plan' }).locator('li');
    await expect(totals).toHaveText(['XL9 / 6', 'L6', 'MW5', 'MT3', 'M6', 'S11 / 20', 'XS8']);
    await expect(totals.first()).toHaveClass(/over/);
    // one place for each fact: no count on the tray, no "buy" pill beside the sentence that says it
    await expect(page.locator('.dock-bins')).not.toContainText(/\d\/\d/);
    await expect(rail(page)).not.toContainText(/buy/i);
  });

  test('shelf codes on the map are drawn at a readable size', async ({ page }) => {
    await openWith(page);
    const sizes = await rail(page).locator('.room-unit svg text').evaluateAll((els) =>
      els.map((t) => parseFloat(getComputedStyle(t).fontSize) * ((t as SVGTextElement).getScreenCTM()?.a ?? 1)),
    );
    expect(sizes).toHaveLength(16);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(MIN_TEXT);
  });

  test('its tip and the tray’s go away for good once used', async ({ page }) => {
    await openWith(page);
    await expect(rail(page).locator('.rail-tip')).toBeVisible();
    await expect(page.locator('.dock-bins .dock-title')).toContainText('click or drag a size');
    await gotoShelf(page, SHELF.U2_T2);
    await expect(rail(page).locator('.rail-tip')).toHaveCount(0);
    await page.getByRole('button', { name: /^Add S bin/ }).click();
    await expect(page.locator('.dock-bins .dock-title')).toHaveText('Add');
    await page.reload();
    await expect(svg(page)).toBeVisible();
    await expect(rail(page).locator('.rail-tip')).toHaveCount(0);
    await expect(page.locator('.dock-bins .dock-title')).toHaveText('Add');
  });

  test.describe('in a window narrower than a laptop', () => {
    test.use({ viewport: { width: 1024, height: 768 } });

    test('is a drawer behind a button, and the shelf takes the whole width', async ({ page }) => {
      await openWith(page);
      await expect(rail(page)).toBeHidden();
      expect((await svg(page).boundingBox())!.width).toBeGreaterThan(960);
      await page.getByRole('button', { name: 'Room map' }).click();
      await expect(rail(page)).toBeVisible();
      await gotoShelf(page, SHELF.U1_T2);
      await expectShelf(page, 'Unit 1', 'T2');
      await expect(rail(page)).toBeHidden();
      expect((await stageText(page)).filter((t) => t.px < MIN_TEXT - 0.01)).toEqual([]);
      expect(await labelledBins(page)).toBe(20);
    });
  });
});

test.describe('labels', () => {
  test('a label too long for its bin is cut with an ellipsis, and the whole of it is in the tooltip and the inspector', async ({ page }) => {
    const long = 'Miscellaneous metric fasteners';
    await openWith(page, demoWith((l) => {
      const col = l.units[0].shelves[2].columns[0];
      if (col.kind === 'stack') col.bins[0].label = long;
    }));
    await gotoShelf(page, SHELF.U1_T2);
    const first = stageBins(page).first();
    const shown = await first.locator('text').first().textContent();
    expect(shown).toMatch(/^Misc.*…$/);
    await expect(first.locator('title')).toContainText(long);
    // nothing drawn on the bin is wider than the bin
    const box = (await first.locator('rect').first().boundingBox())!;
    for (const t of await first.locator('text').all()) {
      const b = (await t.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box.x);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width);
    }
    await first.click();
    await expect(inspector(page).locator('.title-input')).toHaveValue(long);
  });

  test('a bin without a label shows its type code, at a readable size', async ({ page }) => {
    await openWith(page, demoWith((l) => {
      for (const c of l.units[0].shelves[2].columns) if (c.kind === 'stack') for (const b of c.bins) b.label = '';
    }));
    await gotoShelf(page, SHELF.U1_T2);
    await expect(stageBins(page).first().locator('text').first()).toHaveText('S');
    expect(await labelledBins(page)).toBe(20);
    expect((await stageText(page)).filter((t) => t.px < MIN_TEXT - 0.01)).toEqual([]);
  });

  test('something too thin to write on is named just above it', async ({ page }) => {
    test.info().annotations.push({ type: 'why', description: 'a laptop lying flat is 1" tall: about 14 px on a 1280 screen' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWith(page, demoWith((l) => {
      const col = l.units[0].shelves[2].columns[4];
      if (col.kind === 'item') col.item.h = 0.5;
    }));
    await gotoShelf(page, SHELF.U1_T2);
    const laptop = stageColumns(page).filter({ hasText: 'Work laptop' });
    const body = (await laptop.locator('rect').first().boundingBox())!;
    const name = (await laptop.locator('text').boundingBox())!;
    expect(name.y + name.height).toBeLessThanOrEqual(body.y + 1);
    expect((await stageText(page)).filter((t) => t.px < MIN_TEXT - 0.01)).toEqual([]);
    // the name can be clicked like the item itself
    await page.mouse.click(name.x + name.width / 2, name.y + name.height / 2);
    await expect(inspector(page).locator('.title-input')).toHaveValue('Work laptop');
  });
});

test.describe('holding', () => {
  test('with more than fits, everything in it can still be reached and dropped on', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWith(page);
    // Unit 1's three lower shelves emptied into holding: 19 things
    for (const shelf of [SHELF.U1_T3, SHELF.U1_T2, SHELF.U1_T1]) {
      await gotoShelf(page, shelf);
      await openShelfSettings(page);
      await shelfSettings(page).getByRole('button', { name: 'Clear to holding' }).click();
      await expect(toastText(page).last()).toContainText('to holding');
      await page.keyboard.press('Escape');
    }
    const cards = page.locator('.hold-card');
    await expect(cards).toHaveCount(19);
    const dock = (await page.locator('.dock').boundingBox())!;
    const zone = page.locator('[data-hold-zone]');
    // folded: the dock keeps its height, and the drop target stays large
    expect(dock.height).toBeLessThanOrEqual(104);
    const folded = (await zone.boundingBox())!;
    expect(folded.width).toBeGreaterThan(300);
    expect(folded.height).toBeGreaterThan(70);
    await expect(cards.last()).not.toBeInViewport();

    // pointing at it opens it upwards: the last card can be seen and picked
    await zone.hover();
    await expect(cards.last()).toBeInViewport();
    expect((await zone.boundingBox())!.height).toBeGreaterThan(folded.height + 60);
    await cards.last().click();
    await expect(inspector(page).locator('.loc-code')).toHaveText('HOLD-19');
    expect((await page.locator('.dock').boundingBox())!.height).toBe(dock.height);
  });

  test('empty, its title is one line and the drop target says what it is for', async ({ page }) => {
    await openWith(page, demoWith((l) => { l.holding = []; }));
    await expect(page.locator('.hold-empty')).toHaveText('Drop here to take off the shelf');
    const title = (await page.locator('.dock-hold .dock-title').boundingBox())!;
    expect(title.height).toBeLessThanOrEqual(18);
    expect((await page.locator('[data-hold-zone]').boundingBox())!.height).toBeGreaterThan(70);
  });
});

test('the search results stay open when the box is clicked again straight after leaving it', async ({ page }) => {
  await openWith(page);
  const box = page.getByRole('searchbox');
  await box.fill('laptop');
  await expect(page.locator('.search-pop')).toBeVisible();
  // leave and come straight back, faster than the list takes to close
  await box.evaluate((el: HTMLInputElement) => {
    el.blur();
    el.focus();
  });
  await page.waitForTimeout(400);
  await expect(page.locator('.search-pop')).toBeVisible();
  // leaving for good still closes it
  await page.locator('.stage-scroll').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.search-pop')).toHaveCount(0);
});

test('fields have a border that can be seen: at least 3:1 against what is around them, light and dark', async ({ page }) => {
  await openWith(page);
  await gotoShelf(page, SHELF.U1_T2);
  await stageBins(page).first().click();
  for (const theme of ['Light', 'Dark']) {
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: theme }).click();
    const ratios = await page.evaluate(() => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page: nothing outside this function exists there
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = (c: string) => {
        const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      /** The first background behind an element that is not see-through. */
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- as above
      const behind = (el: Element | null): string => {
        for (let e = el; e; e = e.parentElement) {
          const bg = getComputedStyle(e).backgroundColor;
          if (!bg.endsWith(', 0)') && bg !== 'transparent') return bg;
        }
        return 'rgb(255, 255, 255)';
      };
      const fields = [...document.querySelectorAll('.search input, .inspector-pane input:not([type=color]), .inspector-pane textarea, .inspector-pane select, .inspector-pane .chips')];
      return fields.map((f) => {
        const a = lum(getComputedStyle(f).borderTopColor);
        const worst = Math.max(...[behind(f), behind(f.parentElement)].map((bg) => {
          const b = lum(bg);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }).map((r) => 1 / r));
        return 1 / worst;
      });
    });
    expect(ratios.length).toBeGreaterThanOrEqual(5);
    expect(Math.min(...ratios), `${theme} theme`).toBeGreaterThanOrEqual(3);
  }
});
