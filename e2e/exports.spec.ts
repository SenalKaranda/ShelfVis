import type { Page } from '@playwright/test';
import { DEMO, DEMO_FILE, dialogs, expect, openWith, readDownload, test } from './helpers';
import type { Layout } from '../src/model/types';
import { binsOf, isBin } from '../src/model/rules';
import { catalogEntry } from '../src/model/catalog';

/** Click a button that starts a download and return the file's bytes. */
/** A size from an older file with the numbers the catalog has for it today. */
function today<T extends { id: string }>(t: T): T {
  const now = catalogEntry(t.id)?.bin;
  return now ? { ...t, w: now.w, d: now.d, h: now.h } : t;
}

async function grab(page: Page, button: string): Promise<{ name: string; bytes: Uint8Array; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  const bytes = await readDownload(download);
  return { name: download.suggestedFilename(), bytes, text: new TextDecoder().decode(bytes) };
}

/** The demo room with Unit 1 › Tier 3 lowered to 10", which leaves seven stacks too tall for it. */
function demoWithProblems(): Layout {
  const l = structuredClone(DEMO);
  l.units[0].shelves[1].h = 10;
  return l;
}

test.describe('exports', () => {
  test('picture downloads: PNG and SVG, always drawn in the light theme', async ({ page }) => {
    await openWith(page);
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Export' }).click();

    const png = await grab(page, 'Download PNG image');
    expect(png.name).toMatch(/^demo-storage-room-\d{4}-\d{2}-\d{2}-all\.png$/);
    expect(Array.from(png.bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.bytes.length).toBeGreaterThan(50_000);

    const svg = await grab(page, 'Download SVG (scalable)');
    expect(svg.name).toMatch(/-all\.svg$/);
    expect(svg.text).toMatch(/^<\?xml[^>]*\?>\n<svg /);
    for (const s of ['Demo storage room', 'Unit 4', 'Network gear', 'Holding area']) expect(svg.text).toContain(s);
    expect(svg.text).toContain('fill="#ffffff"'); // light background even though the app is in dark mode
    expect(svg.text).not.toContain('#0f1117');
    expect(svg.text).not.toContain('#dc2626'); // nothing is wrong, so nothing is outlined in red
    // lengths written in the drawing use ″, as the app does
    expect(svg.text).toMatch(/open top · max [\d.]+″ stack/);
    expect(svg.text).toMatch(/[\d.]+″ free/);
    expect(svg.text).not.toMatch(/&quot; (free|stack)/);
  });

  test('text downloads: plain text and CSV', async ({ page }) => {
    await openWith(page);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Text & spreadsheet' }).click();
    await expect(page.getByRole('textbox', { name: 'Text export' })).toHaveValue(/Demo storage room/);

    const txt = await grab(page, 'Download .txt');
    expect(txt.name).toMatch(/^demo-storage-room-\d{4}-\d{2}-\d{2}\.txt$/);
    for (const s of ['SHELFVIS LAYOUT: Demo storage room', 'UNIT 4', 'B-004 [U1-T3-C1-L1] "Network gear"', 'Work laptop', 'contents: Switch; Patch cables; Access point']) expect(txt.text).toContain(s);

    const csv = await grab(page, 'Download CSV (Excel / Sheets)');
    expect(csv.name).toMatch(/\.csv$/);
    const lines = csv.text.trim().split(/\r?\n/);
    expect(lines.length).toBeGreaterThan(50); // a header plus one row per bin and item
    expect(lines[0]).toMatch(/^ID,Location,/);
    expect(lines.find((l) => l.includes('Network gear'))).toMatch(/^B-004,U1-T3-C1-L1,/);
  });

  test('the single-layout download is the layout itself', async ({ page }) => {
    await openWith(page);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    const json = await grab(page, 'Download this layout (.json)');
    expect(json.name).toMatch(/\.shelfvis\.json$/);
    const saved = JSON.parse(json.text);
    expect(saved.units).toEqual(DEMO.units);
    // a layout has no bin sizes of its own, so its file carries the ones it uses, with how many are owned
    const used = new Set([...DEMO.units.flatMap((u) => u.shelves.flatMap((sh) => sh.columns)), ...DEMO.holding].flatMap((c) => (isBin(c.things[0]) ? [binsOf(c)[0].typeId] : [])));
    // the demo file is from before the catalog had the maker's numbers for all of them: a built-in size goes out with today's
    expect(saved.binTypes).toEqual(JSON.parse(DEMO_FILE).binTypes.filter((t: { id: string }) => used.has(t.id)).map(today));
    expect(saved.binTypes.find((t: { code: string }) => t.code === 'XL')).toMatchObject({ id: 'rs-xl', w: 16.5, d: 14.75, h: 7, owned: 6 });
    expect(saved.holding).toEqual(DEMO.holding);
  });

  test('print lays out one page per unit plus a summary', async ({ page }) => {
    await openWith(page);
    await page.evaluate(() => {
      window.print = () => document.documentElement.setAttribute('data-print-called', '');
    });
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('button', { name: 'Print / save as PDF' }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.locator('.print-page')).toHaveCount(5);
    await expect(page.locator('html')).toHaveAttribute('data-print-called', '');

    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-root')).toBeVisible();
    await expect(page.locator('.app')).toBeHidden();
    await expect(page.locator('.print-page').first()).toContainText('Unit 1');
    await expect(page.locator('.print-page').first().locator('.print-drawing svg')).toBeVisible();
    await expect(page.locator('.print-page').first().locator('.print-table thead th')).toHaveText(['ID', 'Location', 'Type', 'Label', 'Contents / notes']);
    await expect(page.locator('.print-page').first().locator('.print-table tr', { hasText: 'Network gear' }).locator('td').first()).toHaveText('B-004');
    await expect(page.locator('.print-page').last()).toContainText('Bin totals');
    // the demo plans 9 XL bins but owns 6: a warning, the only thing listed under Problems
    await expect(page.locator('.print-page').last().locator('li')).toHaveText(['XL: plan uses 9 but you own 6 (need 3 more).']);

    // the print sheets go away again once the print dialog closes
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.print-root')).toHaveCount(0);
  });

  test('things that do not fit are outlined in red in the picture and on the printed sheets', async ({ page }) => {
    await openWith(page, demoWithProblems());
    await page.evaluate(() => {
      window.print = () => {};
    });
    await page.getByRole('button', { name: 'Export' }).click();
    await expect(page.locator('.warn-box')).toContainText('this layout has 7 problems');
    await expect(page.locator('.warn-box')).toContainText('outlined in red');

    const svg = await grab(page, 'Download SVG (scalable)');
    expect(svg.text.match(/stroke="#dc2626"/g)).toHaveLength(7);

    await page.getByRole('button', { name: 'Print / save as PDF' }).click();
    await expect(page.locator('.print-root [stroke="#dc2626"]')).toHaveCount(7);
    // seven things that do not fit, plus the demo's "buy more XL" warning
    await expect(page.locator('.print-page').last().locator('li')).toHaveCount(8);
  });
});
