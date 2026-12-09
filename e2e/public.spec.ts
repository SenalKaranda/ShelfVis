import { devices, type Page } from '@playwright/test';
import { AFFILIATION } from '../src/model/catalog';
import { dialogs, expect, openFresh, openSetup, openWith, setup, test } from './helpers';

/** The notice for phones: made for a larger screen. */
const notice = (page: Page) => page.getByRole('note', { name: 'ShelfVis on a phone' });
const dismissed = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('shelfvis.hints') ?? '{}') as { phone?: boolean }).phone === true);

/** A device from Playwright's list, run in the Chromium this project uses. */
const device = (name: string) => {
  const { defaultBrowserType: _engine, ...rest } = devices[name];
  return rest;
};

for (const [name, size] of [['iPhone 13', { width: 390, height: 844 }], ['Pixel 7', null]] as const) {
  test.describe(`on a phone (${name})`, () => {
    test.use({ ...device(name), ...(size ? { viewport: size } : {}) });

    test('the setup says ShelfVis is made for a larger screen, without covering anything; "Continue anyway" puts it away for good', async ({ page }) => {
      await openFresh(page);
      await expect(notice(page)).toBeVisible();
      await expect(notice(page)).toContainText('ShelfVis is made for a laptop or desktop screen.');
      await expect(notice(page)).toContainText('On a phone, dragging bins and the shelf view are hard to use.');
      await expect(notice(page)).toContainText('stays in this phone’s browser');
      // it reads well: within the window, in text of a readable size, nothing cut off
      const view = page.viewportSize()!;
      const box = (await notice(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(view.width + 0.5);
      expect(await notice(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
      expect(await notice(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      // it is part of the page: the setup starts below it, and its buttons are not under it
      const head = (await setup(page).locator('.setup-head').boundingBox())!;
      expect(head.y).toBeGreaterThanOrEqual(box.y + box.height);
      const next = setup(page).getByRole('button', { name: 'Next' });
      const restore = setup(page).getByRole('button', { name: 'Have a backup file? Restore it' });
      for (const button of [next, restore]) {
        const b = (await button.boundingBox())!;
        expect(b.y, 'the button is below the notice').toBeGreaterThanOrEqual(box.y + box.height);
        // what is at the middle of the button is the button
        expect(await button.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        })).toBe(true);
      }
      // the setup can be used with the notice still there
      await setup(page).getByRole('button', { name: 'Wire shelving 48 × 24', exact: true }).click();
      await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
      expect(await dismissed(page)).toBe(false);

      await notice(page).getByRole('button', { name: 'Continue anyway' }).click();
      await expect(notice(page)).toHaveCount(0);
      expect(await dismissed(page)).toBe(true);
      // what was typed is still there
      await expect(setup(page).getByLabel('Shelf width')).toHaveValue('48');
      await page.reload();
      await expect(setup(page)).toBeVisible();
      await expect(notice(page)).toHaveCount(0);
    });

    test('the app says it too, above everything else, until "Continue anyway"; then never again', async ({ page }) => {
      await openWith(page);
      await expect(notice(page)).toBeVisible();
      const view = page.viewportSize()!;
      const box = (await notice(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(view.width + 0.5);
      // non-blocking: the app under it works
      await page.locator('[data-mini-shelf]').first().waitFor({ state: 'attached' });
      await page.getByRole('button', { name: 'Plan', exact: true }).click();
      await expect(page.locator('.stage-host [data-depth-strip]')).toBeVisible();
      await expect(notice(page)).toBeVisible();
      await page.reload();
      await expect(notice(page)).toBeVisible();
      await notice(page).getByRole('button', { name: 'Continue anyway' }).click();
      await expect(notice(page)).toHaveCount(0);
      await page.reload();
      await expect(page.locator('.app')).toBeVisible();
      await expect(notice(page)).toHaveCount(0);
      expect(await dismissed(page)).toBe(true);
    });

    // Opened that way, not turned while open: Playwright cannot resize a phone's window in Firefox (it waits forever).
    test.describe('turned sideways', () => {
      const { width, height } = size ?? devices[name].viewport;
      test.use({ viewport: { width: height, height: width } });
      test('it is still a phone', async ({ page }) => {
        expect(page.viewportSize()!.width).toBeGreaterThan(page.viewportSize()!.height);
        await openFresh(page);
        await expect(notice(page)).toBeVisible();
      });
    });
  });
}

test.describe('not on a phone', () => {
  test('a desktop never sees the notice: in the setup, in the app, or in a narrow window', async ({ page }) => {
    await openFresh(page);
    await expect(notice(page)).toHaveCount(0);
    await openWith(page);
    await expect(notice(page)).toHaveCount(0);
    // a narrow window on a computer is not a phone: the pointer is a mouse
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.app')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    expect(await dismissed(page)).toBe(false);
  });

  for (const name of ['iPad Mini', 'iPad (gen 7)', 'iPad Mini landscape', 'Galaxy Tab S4']) {
    test.describe(`a tablet (${name})`, () => {
      test.use(device(name));
      test('never sees it either', async ({ page }) => {
        await openFresh(page);
        await expect(notice(page)).toHaveCount(0);
        await openWith(page);
        await expect(notice(page)).toHaveCount(0);
      });
    });
  }
});

test.describe('the affiliation line', () => {
  test('is at the foot of the first-run setup, of Setup → Bins and of Help, and names the built-in lines', async ({ page }) => {
    expect(AFFILIATION).toContain('(ReadySpace, AkroBins, IKEA SAMLA, Sterilite)');
    await openFresh(page);
    await expect(setup(page).locator('.affiliation')).toHaveText(AFFILIATION);
    await openWith(page);
    await openSetup(page, 'Bins');
    await expect(dialogs(page).locator('.affiliation')).toHaveText(AFFILIATION);
    // at the foot: after the last list of sizes
    expect(await dialogs(page).locator('.modal-body').evaluate((body) => body.lastElementChild?.classList.contains('affiliation'))).toBe(true);
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Help' }).click();
    await expect(dialogs(page).locator('.affiliation')).toHaveText(AFFILIATION);
  });
});
