/**
 * The readability and layout rules: how big the shelf is drawn, that every
 * label on it can be read, and that nothing which opens or closes around the
 * drawing changes its size.
 */
import type { Locator, Page } from '@playwright/test';
import type { Layout } from '../src/model/types';
import {
  addCard, addGroup, centre, DEMO, depthStrip, depthToggle, dialogs, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, openSetup, openShelfSettings, openWith, pxPerInch,
  SHELF, shelfSettings, stageBins, stageColumns, test, toasts, toastText, topBar,
} from './helpers';
import { binsOf, itemsOf, isBin, isItem } from '../src/model/rules';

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
/** The bin sizes under ADD in the rail, in order. */
const addCards = (page: Page) => rail(page).getByRole('region', { name: 'Add bins' }).locator('.bin-card:not(.bin-card-item)');

/** Every piece of text on the stage as it is drawn: its string and its height in CSS px. */
function stageText(page: Page): Promise<Array<{ text: string; px: number }>> {
  return svg(page).evaluate((root) => {
    const scale = (root as SVGSVGElement).getScreenCTM()!.a;
    return [...root.querySelectorAll('text')].map((t) => ({ text: t.textContent ?? '', px: parseFloat(getComputedStyle(t).fontSize) * scale }));
  });
}

/**
 * How far under MIN_TEXT a size may come out and still count. Firefox rounds every font size to the
 * nearest 1/60 of a unit of the drawing's own coordinates, which are inches, and draws it at that: at
 * Fit, up to about 0.14 px either way (10.01 px asked for, 9.93 px drawn). Nobody can see that, and
 * the app could only avoid it by drawing all of its text larger, so in Firefox that rounding is allowed for.
 */
function slack(page: Page): Promise<number> {
  return svg(page).evaluate((root) => (navigator.userAgent.includes('Firefox') ? (root as SVGSVGElement).getScreenCTM()!.a / 120 : 0.01));
}

/** The text on the stage that is smaller than MIN_TEXT. */
async function smallText(page: Page): Promise<Array<{ text: string; px: number }>> {
  const less = await slack(page);
  return (await stageText(page)).filter((t) => t.px < MIN_TEXT - less);
}

/** Where the drawing is and how big, to a hundredth of a pixel: Firefox has float noise below that (1039.99996 for 1040). */
async function drawingBox(page: Page) {
  const b = (await svg(page).boundingBox())!;
  return { x: hundredths(b.x), y: hundredths(b.y), width: hundredths(b.width), height: hundredths(b.height) };
}
const hundredths = (n: number) => Math.round(n * 100) / 100;

/** How many of the bins on the stage carry a label that can be read. */
async function labelledBins(page: Page): Promise<number> {
  const less = await slack(page);
  return svg(page).evaluate((root, min) => {
    const scale = (root as SVGSVGElement).getScreenCTM()!.a;
    return [...root.querySelectorAll('[data-bin-id]')].filter((b) =>
      [...b.querySelectorAll('text')].some((t) => (t.textContent ?? '').trim() && parseFloat(getComputedStyle(t).fontSize) * scale >= min),
    ).length;
  }, MIN_TEXT - less);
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
          expect((await stageText(page)).length).toBeGreaterThan(0);
          expect(await smallText(page), `shelf ${shelf}, depth strip ${depth ? 'on' : 'off'}`).toEqual([]);
        }
      }
      await gotoShelf(page, SHELF.U1_T2);
      await stageBins(page).first().click();
      await expect(inspector(page)).toBeVisible();
      expect(await smallText(page)).toEqual([]);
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
      const before = await drawingBox(page);
      const scale = await pxPerInch(page);

      await bin(page, 'M2').click(); // far left: in plain view, so nothing needs to scroll either
      await expect(inspector(page)).toBeVisible();
      expect(await drawingBox(page)).toEqual(before);
      expect(await pxPerInch(page)).toBe(scale);

      await page.keyboard.press('Escape');
      await expect(inspector(page)).toBeHidden();
      expect(await drawingBox(page)).toEqual(before);

      // something under where the inspector opens: the drawing slides, at the same size
      await bin(page, 'HDMI').click();
      await expect(inspector(page)).toBeVisible();
      await expect(async () => {
        const now = await drawingBox(page);
        expect(now.x).toBeLessThan(before.x);
        expect([now.width, now.height, now.y]).toEqual([before.width, before.height, before.y]);
      }).toPass();
      expect(await pxPerInch(page)).toBe(scale);
      // …and back where it was once the inspector closes
      await page.keyboard.press('Escape');
      await expect(async () => expect(await drawingBox(page)).toEqual(before)).toPass();
    });

    test('whatever is selected is never left under the inspector', async ({ page }) => {
      await gotoShelf(page, SHELF.U1_T3);
      for (const label of ['Spare keys', 'Speakers', 'Network gear', 'USB sticks']) {
        await clickInSight(page, bin(page, label));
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

test('a dialog stays where it is when a message comes or goes, and no message lies over it', async ({ page }) => {
  await openWith(page);
  await page.getByRole('button', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export & import' });
  await dialog.getByRole('tab', { name: 'Text & spreadsheet' }).click();
  await expect(toasts(page)).toHaveCount(0);
  /** Where the dialog is, once it has finished opening. */
  const where = () => dialog.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const before = await where();
  // copying says so (or that it failed: either is a message)
  await dialog.getByRole('button', { name: 'Copy text' }).click();
  await expect(toasts(page)).toHaveCount(1);
  expect(await where()).toEqual(before);
  const message = (await toasts(page).boundingBox())!;
  expect(message.y).toBeGreaterThanOrEqual(before.y + before.h);
  // and when it goes
  await toasts(page).click();
  await expect(toasts(page)).toHaveCount(0);
  expect(await where()).toEqual(before);
});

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
    // the plan is to scale, so it takes room above the shelf; the shelf stays close to the width it had
    expect(Math.abs(shelf.width - without.width)).toBeLessThan(shelf.width * 0.2);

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

  test('has one shape per column with its depth, is drawn to the scale of the shelf, and marks what is too deep', async ({ page }) => {
    // Unit 1 › Tier 2 made 9" deep: the two laptops (10") and the MW stack (11") stick out the back.
    await openWith(page, demoWith((l) => { l.units[0].shelves[2].d = 9; }));
    await gotoShelf(page, SHELF.U1_T2);
    await depthToggle(page).click();
    const bars = depthStrip(page).locator('[data-depth-col]');
    await expect(bars).toHaveCount(7);
    await expect(bars.first()).toContainText('7.375″');
    await expect(depthStrip(page).locator('[data-too-deep]')).toHaveCount(3);
    await expect(depthStrip(page).locator('[data-too-deep]').first().locator('title')).toHaveText('"Work laptop": 14″ wide, 10″ deep · At the front — 1″ too deep for this shelf');
    await expect(bars.first().locator('title')).toHaveText('S stack ×5: 4.125″ wide, 7.375″ deep · At the front · 1.625″ left behind it');

    // the plan is drawn to the scale of the shelf under it, at any zoom: a 10" laptop is 10" of the view from front to back
    // (measured without its outline, which is drawn half outside the shape)
    const height = () => depthStrip(page).locator('[data-too-deep] rect').first().evaluate((r) => (r as SVGRectElement).getBBox().height * (r as SVGRectElement).getScreenCTM()!.d);
    expect(Math.abs((await height()) - 10 * (await pxPerInch(page)))).toBeLessThan(0.5);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.zoom-val')).toHaveText('150%');
    expect(Math.abs((await height()) - 10 * (await pxPerInch(page)))).toBeLessThan(0.5);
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
      const added = l.units[1].shelves[1].columns.find((c) => isBin(c.things[0]) && binsOf(c)[0].typeId === 'rs-l');
      expect(added?.x).toBeGreaterThan(40);
      expect(added?.x).toBeLessThan(52);
    });
    // over a stack of the same kind, the strip means "on top of it": the MT "Paper" at 16.75"
    const paper = (await depthStrip(page).locator('[data-depth-col]').nth(1).boundingBox())!;
    await dragTo(page, await centre(page.getByRole('button', { name: /^Add MT bin/ })), { x: paper.x + paper.width / 2, y: paper.y + paper.height / 2 });
    await expect(page.locator('.drag-ghost')).toContainText('Stack it here');
    await page.mouse.up();
    await expectSaved(page, (l) => {
      const stack = l.units[1].shelves[1].columns.find((c) => isBin(c.things[0]) && binsOf(c)[0].typeId === 'rs-mt');
      expect(stack && binsOf(stack).length).toBe(2);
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

/**
 * Click something on the stage as a hand would: if it is under the inspector, scroll it out from
 * under first. (Playwright's own click scrolls it first, and in Firefox that sends a stage
 * that can scroll back to its left end, under the inspector again.)
 */
async function clickInSight(page: Page, target: Locator) {
  const b = (await target.boundingBox())!;
  const pane = inspector(page);
  const edge = (await pane.isVisible()) ? (await pane.boundingBox())!.x - 20 : Infinity;
  if (b.x + b.width > edge) await page.locator('.stage-scroll').evaluate((el, dx) => el.scrollBy({ left: dx, behavior: 'instant' }), b.x + b.width - edge);
  const at = await centre(target);
  await page.mouse.click(at.x, at.y);
}

/** How far the stage is scrolled and how far it can go, and how much room its scrollbars take (none). */
function stageScroll(page: Page) {
  return page.locator('.stage-scroll').evaluate((el: HTMLElement) => ({
    x: el.scrollLeft, y: el.scrollTop, maxX: el.scrollWidth - el.clientWidth, maxY: el.scrollHeight - el.clientHeight,
    width: el.scrollWidth, height: el.scrollHeight,
    bars: [el.offsetWidth - el.clientWidth, el.offsetHeight - el.clientHeight], css: getComputedStyle(el).scrollbarWidth,
  }));
}

/** A point on the stage with nothing on it for 40 px around: not on a bin, an item or a depth bar, and not under the inspector. */
function emptySpot(page: Page) {
  return page.evaluate(() => {
    const view = document.querySelector('.stage-scroll')!.getBoundingClientRect();
    const pane = document.querySelector<HTMLElement>('.inspector-pane');
    const right = pane && !pane.hidden ? pane.getBoundingClientRect().left : view.right;
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page: nothing outside this function exists there
    const free = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y);
      return !!el?.closest('.stage-canvas') && !el.closest('[data-col-id], [data-depth-col]');
    };
    for (let y = view.top + 60; y < view.bottom - 60; y += 20)
      for (let x = view.left + 60; x < right - 60; x += 20)
        if ([[0, 0], [-40, 0], [40, 0], [0, -40], [0, 40]].every(([dx, dy]) => free(x + dx, y + dy))) return { x, y };
    throw new Error('no empty space on the stage');
  });
}

const overview = (page: Page) => page.locator('.navigator');
const overviewFrame = (page: Page) => page.locator('.navigator [data-nav-frame]');
/** The part of the drawing the overview's frame is drawn around, in px of the drawing. */
const framed = (page: Page) =>
  overviewFrame(page).evaluate((el) => ({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')), w: Number(el.getAttribute('width')), h: Number(el.getAttribute('height')) }));
/** The overview's picture (inside its border), and how many of its px stand for one px of the drawing. */
async function overviewBox(page: Page) {
  // Its size and what it draws, read at the same moment: it redraws a frame after the zoom changes.
  const { outer, drawn } = await overview(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { outer: { x: r.x, y: r.y, width: r.width, height: r.height }, drawn: (el as SVGSVGElement).viewBox.baseVal.width };
  });
  return { x: outer.x + 1, y: outer.y + 1, width: outer.width - 2, height: outer.height - 2, k: (outer.width - 2) / drawn, outer };
}

test.describe('moving around a zoomed shelf', () => {
  test.beforeEach(async ({ page }) => {
    await openWith(page);
    await gotoShelf(page, SHELF.U1_T2);
  });

  test('there are no scrollbars, and the wheel still scrolls', async ({ page }) => {
    for (let i = 0; i < 3; i++) await page.keyboard.press('+');
    await expect(level(page)).toHaveText('300%');
    const before = await stageScroll(page);
    expect(before.css).toBe('none');
    expect(before.bars).toEqual([0, 0]);
    expect(before.maxX).toBeGreaterThan(500);
    expect(before.maxY).toBeGreaterThan(100);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(140, -60);
    await expect(async () => {
      const now = await stageScroll(page);
      expect(now.x).toBe(before.x + 140);
      expect(now.y).toBe(before.y - 60);
    }).toPass();
  });

  test('the overview is there only when zoomed in, frames what is in view, and moves the view both ways', async ({ page }) => {
    await expect(overview(page)).toHaveCount(0);
    // the inspector covering part of the shelf at Fit is not "zoomed in"
    await bin(page, 'M2').click();
    await expect(inspector(page)).toBeVisible();
    await expect(overview(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    for (let i = 0; i < 3; i++) await page.keyboard.press('+');
    await expect(level(page)).toHaveText('300%');
    await expect(overview(page)).toBeVisible();
    // it catches up a frame after the zoom (it is told by a ResizeObserver): from then on it has the drawing's proportions
    await expect(async () => {
      const b = await overviewBox(page);
      expect(Math.abs(b.height / b.k - (await stageScroll(page)).height)).toBeLessThan(1 / b.k);
    }).toPass();
    // it is in the header row, clear of the drawing
    const box = await overviewBox(page);
    const { k } = box;
    const stage = (await page.locator('.stage-scroll').boundingBox())!;
    expect(box.outer.y + box.outer.height).toBeLessThanOrEqual(stage.y);
    expect(box.outer.height).toBeLessThanOrEqual(44);
    expect(box.outer.width).toBeLessThanOrEqual(160);
    await expect(page.locator('.stage-head .navigator')).toHaveCount(1);
    // the shelf, its floor, one block for each of the seven things on it, and the frame
    await expect(overview(page).locator('rect')).toHaveCount(10);

    // the frame is exactly the part of the drawing that is in view
    const s = await stageScroll(page);
    await expect(async () => expect(await framed(page)).toEqual({ x: s.x, y: s.y, w: stage.width, h: stage.height })).toPass();
    expect(Math.abs(box.height / k - s.height)).toBeLessThan(1 / k);

    // dragging the frame moves the view by as much, across and up and down
    const from = await centre(overviewFrame(page));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 20, from.y + 5, { steps: 4 });
    await expect(async () => {
      const now = await stageScroll(page);
      expect(Math.abs(now.x - (s.x - 20 / k))).toBeLessThan(1.5 / k);
      expect(Math.abs(now.y - (s.y + 5 / k))).toBeLessThan(1.5 / k);
    }).toPass();
    await page.mouse.up();

    // a click anywhere else jumps there: the far right, then the top left corner
    await page.mouse.click(box.x + box.width - 3, box.y + box.height - 3);
    await expect(async () => {
      const now = await stageScroll(page);
      expect(now.x).toBe(now.maxX);
      expect(now.y).toBe(now.maxY);
    }).toPass();
    // the drawing really is somewhere else: the top-left bin is out of sight at one end and in sight at the other
    await expect(bin(page, 'M6')).not.toBeInViewport();
    await page.mouse.click(box.x + 3, box.y + 3);
    await expect(async () => expect(await stageScroll(page)).toMatchObject({ x: 0, y: 0 })).toPass();
    await expect(bin(page, 'M6')).toBeInViewport();
    // nothing on the shelf was selected or moved by any of this
    await expect(inspector(page)).toBeHidden();
    await expect(topBar(page).getByRole('button', { name: 'Undo' })).toBeDisabled();

    // back at Fit it goes away
    await page.keyboard.press('0');
    await expect(overview(page)).toHaveCount(0);
  });

  test('with the inspector open, the frame is the part it leaves visible', async ({ page }) => {
    await bin(page, 'M2').click();
    await expect(inspector(page)).toBeVisible();
    await zoomIn(page);
    await zoomIn(page);
    await expect(level(page)).toHaveText('200%');
    await expect(overview(page)).toBeVisible();
    const box = await overviewBox(page);
    const stage = (await page.locator('.stage-scroll').boundingBox())!;
    const panel = (await inspector(page).boundingBox())!;
    const s = await stageScroll(page);
    // the overview is as wide as the drawing, without the strip kept free to scroll things out from under the inspector
    expect(Math.abs(box.width / box.k - (s.width - panel.width))).toBeLessThan(1 / box.k);
    await expect(async () => expect(await framed(page)).toMatchObject({ w: stage.width - panel.width, h: stage.height })).toPass();
    // dragged to the right end, the last thing on the shelf is in view and not under the inspector
    const from = await centre(overviewFrame(page));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 40, from.y, { steps: 5 });
    await page.mouse.up();
    await expect(async () => {
      const hdmi = (await bin(page, 'HDMI').boundingBox())!;
      expect(hdmi.x + hdmi.width).toBeLessThanOrEqual(panel.x);
      expect(hdmi.x).toBeGreaterThanOrEqual(stage.x);
    }).toPass();
  });

  test('dragging empty space pans the drawing and keeps the selection; a press that does not move deselects', async ({ page }) => {
    // at Fit there is nowhere to go: no hand
    await expect(page.locator('.stage-canvas')).toHaveCSS('cursor', 'auto');
    await bin(page, 'M2').click();
    await expect(inspector(page)).toBeVisible();
    await zoomIn(page);
    await zoomIn(page);
    await zoomIn(page);
    await expect(level(page)).toHaveText('300%');
    await expect(page.locator('.stage-canvas')).toHaveCSS('cursor', 'grab');
    await page.locator('.stage-scroll').evaluate((el) => el.scrollBy({ left: 700, top: 0, behavior: 'instant' }));

    const spot = await emptySpot(page);
    const before = await stageScroll(page);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x - 60, spot.y + 20, { steps: 4 });
    await expect(page.locator('body')).toHaveClass(/is-panning/);
    await page.mouse.move(spot.x - 180, spot.y + 50, { steps: 6 });
    // the drawing follows the hand: dragged left and down, it shows what was further right and higher up
    expect(before.y).toBeGreaterThan(50);
    expect(await stageScroll(page)).toMatchObject({ x: before.x + 180, y: before.y - 50 });
    await page.mouse.up();
    await expect(page.locator('body')).not.toHaveClass(/is-panning/);
    expect(await stageScroll(page)).toMatchObject({ x: before.x + 180, y: before.y - 50 });
    // still selected: panning is not a click
    await expect(inspector(page).locator('.title-input')).toHaveValue('M2');
    await expect(page.locator('.drag-ghost')).toHaveCount(0);

    // a press that moves less than a drag would still deselects, as a click on empty space always has
    const again = await emptySpot(page);
    await page.mouse.move(again.x, again.y);
    await page.mouse.down();
    await page.mouse.move(again.x + 2, again.y + 1);
    await page.mouse.up();
    await expect(inspector(page)).toBeHidden();

    // bins are still dragged, not the view
    const grab = await centre(bin(page, 'HDMI'));
    const still = await stageScroll(page);
    await dragTo(page, grab, { x: grab.x - 60, y: grab.y - 30 });
    expect(await stageScroll(page)).toMatchObject({ x: still.x, y: still.y });
    await page.keyboard.press('Escape');
    await expect(page.locator('.drag-ghost')).toHaveCount(0);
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
    // Unit 1 › Tier 2: four stacks of S and XS (4⅛"), two laptops (14") and an MW stack (11") on 70", with a ¼" gap
    const expected: Array<[string, number[]]> = [
      ['Push all left', [0, 4.375, 8.75, 13.125, 17.5, 31.75, 46]],
      ['Center', [6.5, 10.875, 15.25, 19.625, 24, 38.25, 52.5]],
      ['Push all right', [13, 17.375, 21.75, 26.125, 30.5, 44.75, 59]],
      // 14.5" to share between six gaps
      ['Spread evenly', [0, 6.542, 13.083, 19.625, 26.167, 42.583, 59]],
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
    // the heading says how many; the first five are listed, the rest after "Show all"
    await expect(problems.locator('.rail-title')).toHaveText('7 problems');
    await expect(problems.locator('li.error')).toHaveCount(5);
    await problems.getByRole('button', { name: 'Show all 7 (and 1 warning)' }).click();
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
    await page.locator('.stage-meta').getByRole('button', { name: '7 problems', exact: true }).click();
    await expect(problems).toHaveClass(/flash/);
  });

  test('says so when everything fits, and each ADD card counts its kind of bin', async ({ page }) => {
    await openWith(page);
    await expect(rail(page).locator('.all-good')).toHaveText('Everything fits');
    const cards = addGroup(page, 'ReadySpace').locator('.bin-card');
    await expect(cards.locator('.bin-card-code')).toHaveText(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    // planned, and out of how many owned where that is known; more planned than owned stands out
    await expect(cards.locator('.bin-card-n')).toHaveText(['9/6', '6', '5', '3', '6', '11/20', '8']);
    await expect(cards.first()).toHaveClass(/over/);
    await expect(cards.nth(5)).not.toHaveClass(/over/);
    const colours = await cards.locator('.bin-card-n').evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
    expect(colours[0]).not.toBe(colours[1]);
    expect(colours[5]).toBe(colours[1]);
    await expect(addCard(page, 'XL')).toHaveAccessibleName(/9 in the plan \(9 on shelves, 0 in holding\), 6 owned: 3 more needed/);
    await expect(rail(page)).not.toContainText(/buy/i);
    // a size that is not in the plan says 0, quietly
    await expect(addGroup(page, 'AkroBins').locator('.bin-card-n')).toHaveText(Array.from({ length: 12 }, () => '0'));
    await expect(addGroup(page, 'AkroBins').locator('.bin-card.none')).toHaveCount(12);
    // the count follows the plan
    await gotoShelf(page, SHELF.U2_T2);
    await addCard(page, 'L').click();
    await expect(cards.nth(1).locator('.bin-card-n')).toHaveText('7');
  });

  for (const size of [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
    test(`ADD is in the rail and holding has the whole bar below, at ${size.width}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openWith(page);
      const cards = addCards(page);
      // the built-in sizes: 7 ReadySpace, 12 AkroBins, 8 SAMLA and 16 Sterilite, each group under its heading, the checklist above them
      await expect(cards).toHaveCount(43);
      await expect(rail(page).locator('.add-group-name')).toHaveText(['ReadySpace', 'AkroBins', 'IKEA SAMLA', 'Sterilite']);
      const filter = (await rail(page).getByRole('button', { name: /^Bins shown under Add/ }).boundingBox())!;
      expect(filter.y + filter.height).toBeLessThanOrEqual((await rail(page).locator('.add-group-name').first().boundingBox())!.y);
      // every card is whole, inside the rail, with nothing on it cut short
      const r = (await rail(page).boundingBox())!;
      for (const card of await cards.all()) {
        const b = (await card.boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(r.x);
        expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width);
      }
      const cut = await cards.locator('.bin-card-dims, .bin-card-code').evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
      );
      expect(cut).toEqual([]);
      // the rail in order: the map, what is wrong, then the cards
      const tops = [];
      for (const part of ['.rail-map', '.rail-problems', '.rail-add']) tops.push((await rail(page).locator(part).boundingBox())!.y);
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      // nothing to add from in the bar at the bottom: it is holding, from edge to edge
      await expect(page.locator('.dock .bin-card')).toHaveCount(0);
      const stage = (await page.locator('.stage-scroll').boundingBox())!;
      const zone = (await page.locator('[data-hold-zone]').boundingBox())!;
      expect(zone.width).toBeGreaterThan(stage.width - 40);
    });
  }

  test('in a low window the rail scrolls as one: nothing in it scrolls inside itself, and every card can be reached', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 560 });
    await openWith(page);
    expect(await rail(page).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await rail(page).evaluate((el) => [...el.querySelectorAll('*')].filter((x) => x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)).length)).toBe(0);
    // the last card is reached by scrolling the rail, with ADD's heading and its search box still at the top
    await expect(addCard(page, '3938')).not.toBeInViewport();
    await addCard(page, '3938').scrollIntoViewIfNeeded();
    await expect(addCard(page, '3938')).toBeInViewport({ ratio: 1 });
    await expect(rail(page).locator('.rail-add .rail-title')).toBeInViewport({ ratio: 1 });
    await expect(rail(page).getByRole('searchbox', { name: 'Find a size under Add and Custom' })).toBeInViewport({ ratio: 1 });
    await gotoShelf(page, SHELF.U2_T2);
    await addCard(page, '30270').click();
    await expect(stageBins(page)).toHaveCount(1);
  });

  test('shelf codes on the map are drawn at a readable size', async ({ page }) => {
    await openWith(page);
    const sizes = await rail(page).locator('.room-unit svg text').evaluateAll((els) =>
      els.map((t) => parseFloat(getComputedStyle(t).fontSize) * ((t as SVGTextElement).getScreenCTM()?.a ?? 1)),
    );
    expect(sizes).toHaveLength(16);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(MIN_TEXT);
  });

  test('its tip and the one over the ADD cards go away for good once used', async ({ page }) => {
    await openWith(page);
    await expect(rail(page).locator('.rail-tip')).toBeVisible();
    await expect(rail(page).locator('.rail-add .rail-title')).toHaveText(/^Add\s*click or drag a size$/);
    await gotoShelf(page, SHELF.U2_T2);
    await expect(rail(page).locator('.rail-tip')).toHaveCount(0);
    await page.getByRole('button', { name: /^Add S bin/ }).click();
    await expect(rail(page).locator('.rail-add .rail-title')).toHaveText(/^Add\s*planned \/ owned$/);
    await page.reload();
    await expect(svg(page)).toBeVisible();
    await expect(rail(page).locator('.rail-tip')).toHaveCount(0);
    await expect(rail(page).locator('.rail-add .rail-title')).toHaveText(/^Add\s*planned \/ owned$/);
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
      expect(await smallText(page)).toEqual([]);
      expect(await labelledBins(page)).toBe(20);
    });

    test('bins are added from the drawer: a click adds one, and a drag gets the drawer out of the way', async ({ page }) => {
      await openWith(page);
      await page.getByRole('button', { name: 'Room map' }).click();
      await gotoShelf(page, SHELF.U2_T2);
      await page.getByRole('button', { name: 'Room map' }).click();
      await expect(rail(page)).toBeVisible();
      // a click: the bin is on the shelf, selected (Enter names it), and more can follow
      await addCard(page, 'L').click();
      await expect(stageBins(page)).toHaveCount(1);
      await page.keyboard.press('Enter');
      await expect(inspector(page).locator('.title-input')).toBeFocused();
      await expect(rail(page)).toBeVisible();
      // a drag: once it is under way the drawer is gone, and the shelf under it can be dropped on
      const from = await centre(addCard(page, 'MW'));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 2, from.y, { steps: 2 });
      await expect(rail(page)).toBeVisible();
      await page.mouse.move(from.x + 12, from.y - 8, { steps: 3 });
      await expect(page.locator('.drag-ghost')).toBeVisible();
      await expect(rail(page)).toBeHidden();
      const front = (await page.locator('.stage-host [data-front]').boundingBox())!;
      await page.mouse.move(front.x + 60, front.y + front.height - 20, { steps: 8 });
      await page.mouse.up();
      await expect(stageBins(page)).toHaveCount(2);
      await expectSaved(page, (l) => expect(l.units[1].shelves[2].columns.map((c) => c.x)[0]).toBeLessThan(8));
    });
  });
});

test.describe('labels', () => {
  test('a label too long for its bin is cut with an ellipsis, and the whole of it is in the tooltip and the inspector', async ({ page }) => {
    const long = 'Miscellaneous metric fasteners';
    await openWith(page, demoWith((l) => {
      const col = l.units[0].shelves[2].columns[0];
      if (isBin(col.things[0])) binsOf(col)[0].label = long;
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
      for (const c of l.units[0].shelves[2].columns) if (isBin(c.things[0])) for (const b of binsOf(c)) b.label = '';
    }));
    await gotoShelf(page, SHELF.U1_T2);
    await expect(stageBins(page).first().locator('text').first()).toHaveText('S');
    expect(await labelledBins(page)).toBe(20);
    expect(await smallText(page)).toEqual([]);
  });

  test('something too thin to write on is named just above it', async ({ page }) => {
    test.info().annotations.push({ type: 'why', description: 'a laptop lying flat is 1" tall: about 14 px on a 1280 screen' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await openWith(page, demoWith((l) => {
      const col = l.units[0].shelves[2].columns[4];
      if (isItem(col.things[0])) itemsOf(col)[0].h = 0.5;
    }));
    await gotoShelf(page, SHELF.U1_T2);
    const laptop = stageColumns(page).filter({ hasText: 'Work laptop' });
    const body = (await laptop.locator('rect').first().boundingBox())!;
    const name = (await laptop.locator('text').boundingBox())!;
    expect(name.y + name.height).toBeLessThanOrEqual(body.y + 1);
    expect(await smallText(page)).toEqual([]);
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
    expect(folded.width).toBeGreaterThan(1000);
    expect(folded.height).toBeGreaterThan(70);
    await expect(cards.last()).not.toBeInViewport();

    // pointing at it opens it upwards: the last card can be seen and picked
    await zone.hover();
    await expect(cards.last()).toBeInViewport();
    expect((await zone.boundingBox())!.height).toBeGreaterThan(folded.height + 20);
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
  const box = page.getByRole('searchbox', { name: 'Search bins and items' });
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
        // A switch (a tick box drawn as a track) has no border: what shows is its track, against what is behind it.
        const track = f.matches('.switch input');
        const a = lum(track ? getComputedStyle(f).backgroundColor : getComputedStyle(f).borderTopColor);
        const worst = Math.max(...(track ? [behind(f.parentElement)] : [behind(f), behind(f.parentElement)]).map((bg) => {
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
