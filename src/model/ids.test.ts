/**
 * Permanent IDs: every bin is B-00n and every custom item I-00n, for good.
 */
import { describe, expect, it } from 'vitest';
import demoV1 from '../../e2e/fixtures/demo-v1.shelfvis.json' with { type: 'json' };
import demoV2 from '../../e2e/fixtures/demo-v2.shelfvis.json' with { type: 'json' };
import { defaultLayout } from './defaults';
import { exportCSV, exportJSON, exportText, parseLayout, refNumber, search } from './io';
import { addBin, addItem, applyDrop, duplicate, moveToHolding, moveToShelf, newItem, removeSelection, updateBin } from './ops';
import { binsOf, itemsOf, isBin, isItem, allColumns, resolveDrop } from './rules';
import { fourUnits, reopen, testRoom } from './testing';
import type { SizedLayout } from './types';

const S = 'bt-s';
const XL = 'bt-xl';

function must<R extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}

/** Every permanent ID in the layout, in reading order. */
const refs = (l: SizedLayout) => [...allColumns(l)].flatMap((c) => (isItem(c.things[0]) ? [itemsOf(c)[0].ref] : binsOf(c).map((b) => b.ref)));
const binByRef = (l: SizedLayout, ref: string) => [...allColumns(l)].flatMap((c) => binsOf(c)).find((b) => b.ref === ref)!;

/** Three S bins stacked on Unit 1 › Tier 3, a laptop beside them, one XL on Unit 2 › Tier 3. */
function room() {
  let layout = fourUnits();
  const a = layout.units[0].shelves[1].id;
  const b = layout.units[1].shelves[1].id;
  for (let i = 0; i < 3; i++) layout = must(addBin(layout, S, a)).layout;
  layout = must(addItem(layout, newItem({ label: 'Laptop', w: 14, d: 10, h: 1 }), a)).layout;
  layout = must(addBin(layout, XL, b)).layout;
  return { layout, a, b };
}

describe('issuing IDs', () => {
  it('a new layout has issued none; bins count B-001…, items I-001…, each on its own counter', () => {
    expect(defaultLayout()).toMatchObject({ version: 6, lastRef: { bin: 0, item: 0 } });
    const { layout } = room();
    expect(refs(layout)).toEqual(['B-001', 'B-002', 'B-003', 'I-001', 'B-004']);
    expect(layout.lastRef).toEqual({ bin: 4, item: 1 });
  });

  it('an item has no ID until it is added, and adding one to holding counts too', () => {
    const item = newItem({ label: 'Bag' });
    expect(item.ref).toBe('');
    const { layout } = room();
    const r = must(addItem(layout, item, null));
    expect(r.layout.holding[0]).toMatchObject({ things: [{ kind: 'item', ref: 'I-002', label: 'Bag' }] });
    expect(item.ref).toBe(''); // the caller's object is not touched
  });

  it('a refused add does not use up a number', () => {
    const { layout, a } = room();
    const tooWide = addItem(layout, newItem({ w: 200 }), a);
    expect(tooWide.ok).toBe(false);
    expect(tooWide.layout.lastRef).toEqual({ bin: 4, item: 1 });
    expect(refs(must(addBin(layout, S, a)).layout)).toContain('B-005');
  });

  it('goes past 999 without running out', () => {
    const l = { ...testRoom(), lastRef: { bin: 999, item: 0 } };
    expect(refs(must(addBin(l, S, null)).layout)).toEqual(['B-1000']);
  });
});

describe('IDs are permanent', () => {
  it('moving keeps the ID: along the shelf, to another shelf, to holding and back', () => {
    const { layout, a, b } = room();
    const xl = binByRef(layout, 'B-004');
    let l = must(applyDrop(layout, { kind: 'bin', binId: xl.id }, resolveDrop(layout, { kind: 'bin', binId: xl.id }, { area: 'shelf', shelfId: b, x: 30, y: 0 }))).layout;
    l = must(moveToShelf(l, { kind: 'bin', binId: xl.id }, a)).layout;
    l = must(moveToHolding(l, { kind: 'bin', binId: xl.id })).layout;
    l = must(moveToShelf(l, { kind: 'bin', binId: xl.id }, b)).layout;
    expect(binByRef(l, 'B-004').id).toBe(xl.id);
    // a bin lifted out of the middle of a stack, and the ones left behind, keep theirs
    const mid = binByRef(l, 'B-002');
    l = must(moveToShelf(l, { kind: 'bin', binId: mid.id }, b)).layout;
    expect(refs(l).sort()).toEqual(['B-001', 'B-002', 'B-003', 'B-004', 'I-001']);
    expect(l.lastRef).toEqual({ bin: 4, item: 1 });
  });

  it('editing a bin never changes its ID', () => {
    const { layout } = room();
    const bin = binByRef(layout, 'B-002');
    const l = updateBin(layout, bin.id, { label: 'Fuses', contents: '5A\n10A' });
    expect(binByRef(l, 'B-002')).toMatchObject({ id: bin.id, label: 'Fuses' });
  });

  it('a duplicate gets a new ID: a bin, an item, and every bin of a stack', () => {
    const { layout, a } = room();
    const one = must(duplicate(layout, { kind: 'bin', binId: binByRef(layout, 'B-001').id }));
    expect(refs(one.layout).filter((r) => r.startsWith('B')).sort()).toEqual(['B-001', 'B-002', 'B-003', 'B-004', 'B-005']);
    expect(one.select).toEqual({ kind: 'bin', binId: binByRef(one.layout, 'B-005').id });

    const laptop = layout.units[0].shelves[1].columns.find((c) => isItem(c.things[0]))!;
    const item = must(duplicate(layout, { kind: 'column', columnId: laptop.id })).layout;
    expect(refs(item).filter((r) => r.startsWith('I'))).toEqual(['I-001', 'I-002']);

    const stack = layout.units[0].shelves[1].columns.find((c) => isBin(c.things[0]))!;
    const whole = must(duplicate(layout, { kind: 'column', columnId: stack.id })).layout;
    expect(refs(whole).filter((r) => r.startsWith('B')).sort()).toEqual(['B-001', 'B-002', 'B-003', 'B-004', 'B-005', 'B-006', 'B-007']);
    expect(whole.lastRef.bin).toBe(7);
    expect(new Set(refs(whole)).size).toBe(refs(whole).length);
    expect(layout.lastRef.bin).toBe(4); // the layout it was copied from is untouched
    expect(a).toBe(layout.units[0].shelves[1].id);
  });

  it('a deleted ID is retired: the next bin gets a number never used before', () => {
    const { layout, a } = room();
    const gone = must(removeSelection(layout, { kind: 'bin', binId: binByRef(layout, 'B-003').id })).layout;
    expect(refs(gone)).not.toContain('B-003');
    expect(gone.lastRef.bin).toBe(4);
    const next = must(addBin(gone, S, a)).layout;
    expect(refs(next)).toContain('B-005');
    expect(refs(next)).not.toContain('B-003');
    // the same when a whole stack goes, and for items
    const xl = [...allColumns(next)].find((c) => isBin(c.things[0]) && binsOf(c)[0].typeId === XL)!;
    const noXl = must(removeSelection(next, { kind: 'column', columnId: xl.id })).layout;
    expect(refs(must(addBin(noXl, S, a)).layout)).toContain('B-006');
    const laptop = layout.units[0].shelves[1].columns.find((c) => isItem(c.things[0]))!;
    const noItem = must(removeSelection(layout, { kind: 'column', columnId: laptop.id })).layout;
    expect(refs(must(addItem(noItem, newItem(), a)).layout)).toContain('I-002');
  });
});

describe('files', () => {
  const v1 = JSON.stringify(demoV1);
  const v2 = JSON.stringify(demoV2);

  it('export writes version 6 with the IDs and the counter, and importing it back keeps them', () => {
    const { layout } = room();
    const file = JSON.parse(exportJSON(layout));
    expect(file.version).toBe(6);
    expect(file.lastRef).toEqual({ bin: 4, item: 1 });
    expect(file.settings.codes).toBe('id+position');
    const back = reopen(exportJSON(layout));
    expect(refs(back)).toEqual(refs(layout));
    expect(back.lastRef).toEqual(layout.lastRef);
    expect(back.units).toEqual(layout.units);
  });

  it('a deleted ID stays retired across export and import, because the counter travels with the file', () => {
    const { layout, a } = room();
    const xl = binByRef(layout, 'B-004');
    const gone = must(removeSelection(layout, { kind: 'bin', binId: xl.id })).layout;
    const back = reopen(exportJSON(gone));
    expect(refs(must(addBin(back, S, a)).layout)).toContain('B-005');
  });

  it('a version-1 file is migrated on the way in: the demo room gets its IDs in reading order', () => {
    const l = reopen(v1);
    expect(l.version).toBe(6);
    expect(l.settings).toEqual({ gap: 0.25, headroom: 0.5, snap: 0.25, codes: 'id+position', stacking: 'identical', freeStack: true });
    expect(l.lastRef).toEqual({ bin: 48, item: 6 });
    const label = (ref: string) => binByRef(l, ref).label;
    expect([label('B-001'), label('B-004'), label('B-010'), label('B-047'), label('B-048')]).toEqual(['Holiday decor', 'Network gear', 'Mice', 'Paper', 'Misc']);
    expect(l.units[0].shelves[0].columns.map((c) => isItem(c.things[0]) && itemsOf(c)[0].ref)).toEqual(['I-001', 'I-002', false]);
    // exactly what the version-2 fixture holds, and the same every time
    const now = reopen(v2);
    expect(l.units).toEqual(now.units);
    expect(l.holding).toEqual(now.holding);
    expect(reopen(v1).units).toEqual(l.units);
  });

  it('repairs a version-2 file whose IDs are missing, malformed or used twice, without disturbing the good ones', () => {
    const { layout } = room();
    const file = JSON.parse(exportJSON(layout));
    const bins = file.units[0].shelves[1].columns[0].things;
    delete bins[0].ref; // missing
    bins[1].ref = 'B-003'; // the same as the bin above it
    file.units[1].shelves[1].columns[0].things[0].ref = 'XL-9'; // not an ID
    file.lastRef = { bin: 1, item: 'lots' }; // and a counter that is behind
    const l = reopen(JSON.stringify(file));
    // B-003 goes to the first bin that claims it, in file order; the other three get new numbers above every number in use
    expect(refs(l)).toEqual(['B-004', 'B-003', 'B-005', 'I-001', 'B-006']);
    expect(l.lastRef).toEqual({ bin: 6, item: 1 });
  });

  it('accepts IDs written without padding and stores them the usual way', () => {
    const { layout } = room();
    const file = JSON.parse(exportJSON(layout));
    file.units[0].shelves[1].columns[0].things[0].ref = 'B-41';
    const l = reopen(JSON.stringify(file));
    expect(refs(l)[0]).toBe('B-041');
    expect(l.lastRef.bin).toBe(41);
  });

  it('refuses a file from a newer version, saying so', () => {
    const file = { ...JSON.parse(exportJSON(room().layout)), version: 7 };
    expect(() => parseLayout(JSON.stringify(file))).toThrow(/saved by a newer version of ShelfVis \(layout version 7; this one reads up to version 6\)/);
  });
});

/** The same layout set to show position codes only. */
const hidden = (l: SizedLayout): SizedLayout => ({ ...l, settings: { ...l.settings, codes: 'position' } });

describe('where IDs show', () => {
  it('reads an ID however it is typed', () => {
    expect([refNumber('B-042'), refNumber('b042'), refNumber('B42'), refNumber(' i-7 '), refNumber('b-0'), refNumber('042'), refNumber('bin'), refNumber('B-4x')]).toEqual([42, 42, 42, 7, null, null, null, null]);
  });

  it('search finds a bin by its ID, typed as b-002, B002 or b2, and puts it first', () => {
    let { layout } = room();
    layout = updateBin(layout, binByRef(layout, 'B-001').id, { label: 'Spares for b2 printer' });
    for (const q of ['b-002', 'B002', 'b2', 'B-2']) {
      const hits = search(layout, q);
      expect(hits[0], q).toMatchObject({ id: 'B-002', code: 'U1-T3-C1-L2' });
    }
    // "b2" is also ordinary text in a label: that hit follows the ID
    expect(search(layout, 'b2').map((h) => h.id)).toEqual(['B-002', 'B-001']);
    // still typing: "b-00" lists the IDs that start that way
    expect(search(layout, 'b-00').map((h) => h.id)).toEqual(['B-001', 'B-002', 'B-003', 'B-004']);
    expect(search(layout, 'i1')[0]).toMatchObject({ id: 'I-001', title: 'Laptop' });
    expect(search(layout, 'b9')).toEqual([]);
    // a bare letter or number is not an ID search
    expect(search(layout, 'b').map((h) => h.id)).toEqual(['B-001']);
    expect(search(layout, '2').map((h) => h.id)).toEqual(['B-001']);
  });

  it('CSV and text have an ID column', () => {
    const { layout } = room();
    const lines = exportCSV(layout).slice(1).split('\r\n');
    expect(lines[0]).toMatch(/^ID,Location,Unit,Shelf,/);
    expect(lines.slice(1, 6).map((l) => l.split(',').slice(0, 2).join(' '))).toEqual(['B-001 U1-T3-C1-L1', 'B-002 U1-T3-C1-L2', 'B-003 U1-T3-C1-L3', 'I-001 U1-T3-C2', 'B-004 U2-T3-C1-L1']);
    const text = exportText(layout);
    expect(text).toContain('L3 B-003 [U1-T3-C1-L3] (no label)');
    expect(text).toContain('I-001 [U1-T3-C2] Custom item "Laptop"');
    expect(text).toContain('IDs (B-001 for bins, I-001 for items) are permanent');
  });

  it('with "position" codes, IDs are stored but shown nowhere', () => {
    const { layout } = room();
    const l = hidden(layout);
    expect(refs(l)).toEqual(refs(layout));
    expect(exportCSV(l).slice(1).split('\r\n')[0]).toMatch(/^Location,Unit,Shelf,/);
    expect(exportCSV(l)).not.toMatch(/B-00\d/);
    expect(exportText(l)).not.toMatch(/[BI]-00\d/);
    expect(exportText(l)).toContain('L3 [U1-T3-C1-L3] (no label)');
    expect(search(l, 'b-002')).toEqual([]);
    expect(search(l, 'laptop')[0]).toMatchObject({ id: null, code: 'U1-T3-C2' });
    // the backup still carries them, and new bins still take the next number
    const back = reopen(exportJSON(l));
    expect(back.settings.codes).toBe('position');
    expect(refs(back)).toEqual(refs(layout));
    expect(refs(must(addBin(l, S, null)).layout)).toContain('B-005');
  });
});
