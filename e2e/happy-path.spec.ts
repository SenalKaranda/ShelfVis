import {
  centre, columnCount, DEMO, depthStrip, depthToggle, dialogs, dragTo, expect, expectSaved, expectShelf, gotoShelf, inspector, openEmpty, openFresh, openSetup, openWith, pxPerInch,
  savedLayout, SHELF, stageBins, stageColumns, test, toastButton, toasts, toastText, topBar, addCard,
} from './helpers';

test.describe('first run', () => {
  test('shows the help once, then never again unless asked', async ({ page }) => {
    await openFresh(page);
    await expect(dialogs(page)).toHaveAccessibleName('How ShelfVis works');
    await page.getByRole('button', { name: 'Got it' }).click();
    await expect(dialogs(page)).toHaveCount(0);

    await page.reload();
    await expect(page.locator('.app')).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Help' }).click();
    await expect(dialogs(page)).toHaveAccessibleName('How ShelfVis works');
  });

  test('a new visitor starts with one unit, and so does "New blank layout"; more are added in Rack setup', async ({ page }) => {
    await openEmpty(page);
    await expectShelf(page, 'Unit 1', 'T3');
    const shelves = page.locator('[data-mini-shelf]');
    await expect(page.locator('.room-unit')).toHaveCount(1);
    await expect(shelves).toHaveCount(4);
    // the one unit takes the width of the rail: a card of its own, not a lone tile in a grid of two
    const grid = (await page.locator('.room-grid').boundingBox())!;
    const card = (await page.locator('.room-unit').boundingBox())!;
    expect(card.width).toBeGreaterThan(grid.width - 2);
    const drawing = (await page.locator('.room-unit svg').boundingBox())!;
    expect(drawing.height).toBeLessThanOrEqual(190);
    expect(Math.abs(drawing.x + drawing.width / 2 - (card.x + card.width / 2))).toBeLessThan(2);
    // [ and ] have no other unit to go to; ↑ and ↓ stay within this one
    await page.keyboard.press(']');
    await expectShelf(page, 'Unit 1', 'T3');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expectShelf(page, 'Unit 1', 'T1');

    await page.locator('.layout-switch').click();
    await expect(dialogs(page).locator('.layout-list li')).toContainText('1 unit · 0 bins');
    await dialogs(page).getByRole('button', { name: 'New blank layout' }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.layout-switch-name')).toHaveText('Layout 2');
    await expect(shelves).toHaveCount(4);

    await openSetup(page, 'Rack & shelves');
    await dialogs(page).getByRole('button', { name: /^Add unit/ }).click();
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.room-unit')).toHaveCount(2);
    await expect(shelves).toHaveCount(8);
    const unit = [['TOP', true], ['T3', false], ['T2', false], ['T1', false]];
    await expectSaved(page, (l) => expect(l.units.map((u) => u.shelves.map((s) => [s.code, s.open]))).toEqual([unit, unit]));
    const cards = await page.locator('.room-unit').all();
    expect((await cards[1].boundingBox())!.y).toBe((await cards[0].boundingBox())!.y);
  });

  test('imports the demo backup as a new layout', async ({ page }, testInfo) => {
    await openFresh(page);
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('tab', { name: 'Backup & import' }).click();
    await page.locator('input[type=file]').setInputFiles(`${testInfo.project.testDir}/fixtures/demo.shelfvis.json`);
    await expect(page.locator('.import-ok')).toContainText('Ready to import Demo storage room: 4 units, 7 bin types');
    await page.getByRole('button', { name: 'Import as a new layout' }).click();

    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.locator('.layout-switch-name')).toHaveText('Demo storage room');
    await expect(toasts(page)).toHaveText('Imported "Demo storage room" as a new layout.');
    // it opens on the first shelf that has something on it
    await expectShelf(page, 'Unit 1', 'TOP');
    await expect(stageBins(page)).toHaveCount(3);
    await expect(page.locator('[data-mini-shelf]')).toHaveCount(16);
  });
});

test.describe('getting around', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('the room map opens a shelf', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T2);
    await expectShelf(page, 'Unit 2', 'T2');
    await expect(stageBins(page)).toHaveCount(0);
    await gotoShelf(page, SHELF.U1_T3);
    await expectShelf(page, 'Unit 1', 'T3');
    await expect(stageBins(page)).toHaveCount(17);
  });

  test('↑ / ↓ step through shelves and [ / ] through units', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T2);
    await page.keyboard.press('ArrowDown');
    await expectShelf(page, 'Unit 2', 'T1');
    await page.keyboard.press('ArrowDown'); // off the bottom of one unit, onto the top of the next
    await expectShelf(page, 'Unit 3', 'TOP');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expectShelf(page, 'Unit 2', 'T2');
    await page.keyboard.press(']');
    await expectShelf(page, 'Unit 3', 'T2');
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await expectShelf(page, 'Unit 1', 'T2');
    // the arrow buttons do the same as the keys
    await page.getByRole('button', { name: 'Next shelf' }).click();
    await expectShelf(page, 'Unit 1', 'T1');
    await page.getByRole('button', { name: 'Previous shelf' }).click();
    await expectShelf(page, 'Unit 1', 'T2');
  });

  test('search finds a label and jumps to it', async ({ page }) => {
    await page.keyboard.press('/');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.keyboard.type('laptop');
    await expect(page.locator('.search-hit-title')).toHaveText(['Work laptop', 'Spare laptop']);
    await page.keyboard.press('Enter');
    await expectShelf(page, 'Unit 1', 'T2');
    await expect(inspector(page).locator('.title-input')).toHaveValue('Work laptop');
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T2-C5');
  });

  test('search also looks inside contents, and a hit can be clicked', async ({ page }) => {
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.keyboard.type('hdmi 2m');
    await expect(page.locator('.search-hit')).toHaveCount(1);
    await page.locator('.search-hit').click();
    await expectShelf(page, 'Unit 1', 'T2');
    await expect(inspector(page).locator('.title-input')).toHaveValue('HDMI');
    await expect(page.locator('.search-pop')).toHaveCount(0);
  });

  test('the Depth button and V switch the depth strip on and off; it starts off', async ({ page }) => {
    await expect(depthStrip(page)).toHaveCount(0);
    await expect(depthToggle(page)).toHaveAttribute('aria-pressed', 'false');
    await depthToggle(page).click();
    await expect(depthStrip(page)).toHaveCount(1);
    await expect(depthToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.stage-scroll').click({ position: { x: 5, y: 5 } }); // focus back on the shelf
    await page.keyboard.press('v');
    await expect(depthStrip(page)).toHaveCount(0);
    await page.keyboard.press('v');
    await expect(depthStrip(page)).toHaveCount(1);
  });

  test('the theme menu switches to dark', async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const bg = await page.locator('body').evaluate((b) => getComputedStyle(b).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    expect(r + g + b, `body background ${bg} should be dark`).toBeLessThan(150);
  });

  test('Setup → Bin sizes lists every bin type', async ({ page }) => {
    await openSetup(page, 'Bin sizes');
    await expect(dialogs(page)).toHaveAccessibleName('Bin sizes');
    await expect(dialogs(page).getByRole('textbox', { name: 'Code' })).toHaveCount(7);
    await expect(dialogs(page).getByRole('textbox', { name: 'Code' }).first()).toHaveValue('XL');
    await page.keyboard.press('Escape');
    await expect(dialogs(page)).toHaveCount(0);
  });
});

test.describe('bin sizes', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('a new bin type appears among the ADD cards', async ({ page }) => {
    await openSetup(page, 'Bin sizes');
    await dialogs(page).getByRole('button', { name: 'Add bin type' }).click();
    await dialogs(page).getByRole('button', { name: 'Add bin type' }).click();
    const codes = dialogs(page).getByRole('textbox', { name: 'Code' });
    await expect(codes).toHaveCount(9);
    await expect(codes.nth(7)).toHaveValue('NEW');
    await expect(codes.nth(8)).toHaveValue('NEW2');
    await dialogs(page).getByRole('button', { name: 'Done' }).click();
    await expect(addCard(page, 'NEW2')).toBeVisible();
  });

  test('deleting a type asks first, removes its bins everywhere, and can be undone', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3);
    await expect(stageBins(page)).toHaveCount(17);
    await openSetup(page, 'Bin sizes');
    await dialogs(page).getByRole('button', { name: 'Delete XL' }).click();
    await expect(dialogs(page).last()).toContainText('9 XL bins are in this layout');
    await dialogs(page).last().getByRole('button', { name: 'Delete type and 9 bins' }).click();
    await expect(toastText(page)).toHaveText('Deleted XL and its 9 bins');
    await expect(dialogs(page)).toHaveCount(1);
    await expect(dialogs(page).getByRole('textbox', { name: 'Code' })).toHaveCount(6);
    await page.keyboard.press('Escape');

    await expect(addCard(page, 'XL')).toHaveCount(0);
    await expect(stageBins(page)).toHaveCount(15); // the two XL bins on this shelf are gone
    await expectSaved(page, (l) => {
      expect(l.binTypes.map((t) => t.code)).toEqual(['L', 'MW', 'MT', 'M', 'S', 'XS']);
      expect(columnCount(l)).toBe(columnCount(DEMO) - 4);
    });

    await topBar(page).getByRole('button', { name: 'Undo' }).click();
    await expect(addCard(page, 'XL')).toBeVisible();
    await expect(stageBins(page)).toHaveCount(17);
    // bins came back on several shelves, so the message says what was undone rather than where
    await expect(toastText(page)).toHaveText(['Undone: bin sizes']);
  });
});

test.describe('placement rules', () => {
  test('a new layout starts with no gap and no headroom; a saved layout keeps its own', async ({ page }) => {
    await openEmpty(page);
    await openSetup(page, 'Placement rules');
    await expect(dialogs(page).getByLabel('Gap between neighbours')).toHaveValue('0');
    await expect(dialogs(page).getByLabel('Headroom above stacks')).toHaveValue('0');
    await page.keyboard.press('Escape');
    // nothing is reserved above a stack, so there is no "max stack" line on the shelf
    await expect(page.locator('.stage-host svg')).not.toContainText('max stack');
    // two different bins sit flush against each other
    await addCard(page, 'XL').click();
    await addCard(page, 'L').click();
    await expectSaved(page, (l) => expect(l.units[0].shelves[1].columns.map((c) => c.x)).toEqual([0, 16.5]));

    await openWith(page);
    await openSetup(page, 'Placement rules');
    await expect(dialogs(page).getByLabel('Gap between neighbours')).toHaveValue('0.25');
    await expect(dialogs(page).getByLabel('Headroom above stacks')).toHaveValue('0.5');
  });
});

/** Unit 1 › T3 as [left edge, bins in the stack] per column. */
const shape = (l: typeof DEMO) => l.units[0].shelves[1].columns.map((c) => (c.kind === 'stack' ? [c.x, c.bins.length] : [c.x, 'item']));

/** Left edges (inches) of everything on Unit 2 › T3. */
const lefts = (l: typeof DEMO) => l.units[1].shelves[1].columns.map((c) => c.x);

test.describe('working on a shelf', () => {
  test.beforeEach(({ page }) => openWith(page));

  test('selecting a bin shows it in the inspector, and contents become chips', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3);
    await stageBins(page).first().click();
    await expect(inspector(page).locator('.eyebrow').first()).toContainText('XL bin');
    await expect(inspector(page).locator('.title-input')).toHaveValue('Network gear');
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T3-C1-L1');
    await expect(inspector(page).locator('.chip-item')).toHaveText(['Switch', 'Patch cables', 'Access point']);

    const chip = inspector(page).getByRole('textbox', { name: 'Add contents' });
    await chip.fill('HDMI cables');
    await chip.press('Enter');
    await chip.fill('USB-C dongles');
    await chip.press('Enter');
    await expect(inspector(page).locator('.chip-item')).toHaveText(['Switch', 'Patch cables', 'Access point', 'HDMI cables', 'USB-C dongles']);

    await inspector(page).getByRole('button', { name: 'Remove Patch cables' }).click();
    await expect(inspector(page).locator('.chip-item')).toHaveCount(4);
    await expectSaved(page, (l) => {
      const col = l.units[0].shelves[1].columns[0];
      expect(col.kind === 'stack' && col.bins[0].contents).toBe('Switch\nAccess point\nHDMI cables\nUSB-C dongles');
    });
  });

  test('clicking an ADD card adds a bin and puts the cursor in its label', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    await expect(stageBins(page)).toHaveCount(3);
    await addCard(page, 'XS').click();
    await expect(stageBins(page)).toHaveCount(4);
    await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
    await page.keyboard.type('Spare screws');
    await page.keyboard.press('Escape');
    await expect(page.locator('.stage-host svg')).toContainText('Spare screws');
    await expectSaved(page, (l) => {
      const labels = l.units[1].shelves[1].columns.flatMap((c) => (c.kind === 'stack' ? c.bins.map((b) => b.label) : []));
      expect(labels).toContain('Spare screws');
    });
  });

  test('clicking a size six times builds one stack, and starts a second column only at the height limit', async ({ page }) => {
    await openEmpty(page); // Unit 1 › Tier 3: 17" clear, no headroom. S bins are 3" tall, so five fit.
    for (let n = 1; n <= 5; n++) {
      await addCard(page, 'S').click();
      await expect(stageBins(page)).toHaveCount(n);
      await expect(stageColumns(page)).toHaveCount(1);
      // the new bin is selected, on top, with the cursor in its label
      await expect(inspector(page).locator('.loc-code')).toHaveText(`U1-T3-C1-L${n}`);
      await expect(inspector(page).getByRole('textbox', { name: 'Label' })).toBeFocused();
    }
    await expectSaved(page, (l) => expect(shape(l)).toEqual([[0, 5]]));

    await addCard(page, 'S').click();
    await expect(stageColumns(page)).toHaveCount(2);
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T3-C2-L1');
    await expectSaved(page, (l) => expect(shape(l)).toEqual([[0, 5], [4.125, 1]]));

    // with the full stack selected, the next one goes on the stack that still has room
    await stageBins(page).first().click();
    await addCard(page, 'S').click();
    await expect(inspector(page).locator('.loc-code')).toHaveText('U1-T3-C2-L2');
    // a different size cannot stack on either: it gets its own column
    await addCard(page, 'XS').click();
    await expectSaved(page, (l) => expect(shape(l)).toEqual([[0, 5], [4.125, 2], [8.25, 1]]));
  });

  test('the keyboard works on the selection: arrows nudge, Ctrl+D copies, Delete removes, undo and redo step through it', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    await stageBins(page).filter({ hasText: 'Paper' }).click();

    await page.keyboard.press('ArrowRight'); // one snap step (¼ in)
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 17]));
    await page.keyboard.press('Shift+ArrowRight'); // a whole inch
    await page.keyboard.press('ArrowLeft');
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 17.75]));

    // a run of nudges is one undo step
    await page.keyboard.press('Control+z');
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 16.75]));
    await page.keyboard.press('Control+Shift+z');
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 17.75]));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+y');
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 17.75]));

    await page.keyboard.press('Control+d');
    await expect(toasts(page)).toHaveText('Duplicated.');
    await expect(stageBins(page)).toHaveCount(4);
    await page.keyboard.press('Delete'); // the copy is what is selected now
    await expect(stageBins(page)).toHaveCount(3);
    await stageBins(page).filter({ hasText: 'Paper' }).click();
    await page.keyboard.press('Backspace');
    await expect(stageBins(page)).toHaveCount(2);
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0]));
  });

  test('+ and − zoom the shelf, 0 fits it again', async ({ page }) => {
    const zoom = page.getByRole('group', { name: 'Zoom' }).locator('.zoom-val');
    await expect(zoom).toHaveText('Fit');
    await page.keyboard.press('+');
    await expect(zoom).toHaveText('150%');
    await page.keyboard.press('=');
    await expect(zoom).toHaveText('200%');
    await page.keyboard.press('-');
    await expect(zoom).toHaveText('150%');
    await page.keyboard.press('0');
    await expect(zoom).toHaveText('Fit');
  });

  test('a drop that cannot work says why, and changes nothing', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3);
    await expect(stageBins(page)).toHaveCount(17);
    // a third MT (8" tall) on the stack of two would be 24" on a shelf that allows 16.5"
    const mice = page.locator('.stage-host [data-bin-id]', { hasText: 'Mice' });
    await dragTo(page, await centre(addCard(page, 'MT')), await centre(mice));
    const ghost = page.locator('.drag-ghost');
    await expect(ghost).toHaveClass(/bad/);
    await expect(ghost).toContainText('Too tall: 3 × MT = 24", this shelf allows 16.5"');
    await page.mouse.up();
    await expect(ghost).toHaveCount(0);
    await expect(toasts(page)).toContainText('Too tall: 3 × MT');
    await expect(stageBins(page)).toHaveCount(17);
  });

  test('dropping on an occupied spot pushes the neighbour aside, in one undo step', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3); // an XL stack at 0–16.5 and the MT "Paper" at 16.75–27.75
    const paper = page.locator('.stage-host [data-bin-id]', { hasText: 'Paper' });
    const spot = await centre(paper);
    const inch = await pxPerInch(page);
    // an L bin (8" wide) aimed 2" left of the middle of "Paper": squarely on its spot
    await dragTo(page, await centre(addCard(page, 'L')), { x: spot.x - 2 * inch, y: spot.y });
    const ghost = page.locator('.drag-ghost');
    await expect(ghost).toHaveClass(/ok/);
    await expect(ghost).toContainText('16.75″ from the left · pushes its neighbour aside');
    // the neighbour is outlined where it would end up: 8¼" to the right of where it is
    const outline = page.locator('.stage-host [data-pushed]');
    await expect(outline).toHaveCount(1);
    const [from, to] = [(await paper.boundingBox())!, (await outline.boundingBox())!];
    expect((to.x - from.x) / inch).toBeCloseTo(8.25, 0);
    expect(to.width / inch).toBeCloseTo(11, 0);
    await page.mouse.up();

    await expect(outline).toHaveCount(0);
    await expect(stageBins(page)).toHaveCount(4);
    await expect(inspector(page).locator('.eyebrow').first()).toContainText('L bin');
    // XL untouched, "Paper" pushed from 16.75 to 25, the new L where it was dropped
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 25, 16.75]));

    await page.keyboard.press('Escape'); // leave the new bin's label
    await page.keyboard.press('Control+z');
    await expect(stageBins(page)).toHaveCount(3);
    await expectSaved(page, (l) => expect(lefts(l)).toEqual([0, 16.75]));
  });

  test('a drop with nowhere to push the neighbours is refused, and says how much room is missing', async ({ page }) => {
    await gotoShelf(page, SHELF.U1_T3); // seven stacks; 2.75" free
    const before = await savedLayout(page);
    const spot = await centre(page.locator('.stage-host [data-bin-id]', { hasText: 'Mice' }));
    await dragTo(page, await centre(addCard(page, 'L')), { x: spot.x - 2 * (await pxPerInch(page)), y: spot.y });
    const ghost = page.locator('.drag-ghost');
    await expect(ghost).toHaveClass(/bad/);
    const reason = 'Bins only stack on identical bins: L can\'t go on MT. No room to push things aside: L bin needs 8", and only 2.75" is free on this shelf.';
    await expect(ghost).toContainText(reason);
    await expect(page.locator('.stage-host [data-pushed]')).toHaveCount(0);
    await page.mouse.up();
    await expect(toasts(page)).toHaveText(reason);
    await expect(stageBins(page)).toHaveCount(17);
    expect(await savedLayout(page)).toEqual(before);
  });

  test('dropping on a room-map shelf sends the bin there and stays put', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    const paper = page.locator('.stage-host [data-bin-id]', { hasText: 'Paper' });
    const target = page.locator('[data-mini-shelf]').nth(SHELF.U4_T1);
    await dragTo(page, await centre(paper), await centre(target));
    await expect(page.locator('.drag-ghost')).toContainText('Send to Unit 4 › T1');
    await page.mouse.up();

    await expect(toastText(page)).toHaveText('Moved to Unit 4 › Tier 1');
    await expect(toastButton(page, 'Go there')).toBeVisible();
    await expectShelf(page, 'Unit 2', 'T3');
    await expect(stageBins(page)).toHaveCount(2);
    await expect(target).toHaveAttribute('aria-label', /^Unit 4, Tier 1: 1 thing,/);
  });

  test('hovering a room-map shelf while dragging opens it; Esc cancels the drag', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    const before = await savedLayout(page);
    const paper = page.locator('.stage-host [data-bin-id]', { hasText: 'Paper' });
    await dragTo(page, await centre(paper), await centre(page.locator('[data-mini-shelf]').nth(SHELF.U2_T2)));
    await expectShelf(page, 'Unit 2', 'T2'); // sprang open under the pointer
    await expect(page.locator('.drag-ghost')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.drag-ghost')).toHaveCount(0);
    await page.mouse.up();

    await gotoShelf(page, SHELF.U2_T3);
    await expect(stageBins(page)).toHaveCount(3);
    expect(await savedLayout(page)).toEqual(before);
  });

  test('dropping on Holding takes the bin off the shelf', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    await expect(page.locator('.hold-card')).toHaveCount(1);
    const paper = page.locator('.stage-host [data-bin-id]', { hasText: 'Paper' });
    await dragTo(page, await centre(paper), await centre(page.locator('[data-hold-zone]')));
    await expect(page.locator('.drag-ghost')).toContainText('Put in holding');
    await expect(page.locator('.dock-hold')).toHaveClass(/hot/);
    await page.mouse.up();

    await expect(page.locator('.hold-card')).toHaveCount(2);
    await expect(page.locator('.hold-card').last()).toContainText('Paper');
    await expect(stageBins(page)).toHaveCount(2);
  });

  test('everything is still there after a reload', async ({ page }) => {
    await gotoShelf(page, SHELF.U2_T3);
    await depthToggle(page).click();
    await page.getByRole('button', { name: 'Theme' }).click();
    await page.getByRole('menuitem', { name: 'Dark' }).click();
    await addCard(page, 'S').click();
    await page.keyboard.type('Reload me');
    await page.keyboard.press('Escape');
    await expect(page.locator('.save-state')).toHaveText('Saved');
    await expectSaved(page, (l) => expect(JSON.stringify(l)).toContain('Reload me'));

    await page.reload();
    await expectShelf(page, 'Unit 2', 'T3');
    await expect(stageBins(page)).toHaveCount(4);
    await expect(page.locator('.stage-host svg')).toContainText('Reload me');
    await expect(depthStrip(page)).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
