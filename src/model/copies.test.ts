import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup, readImportFile } from './backup';
import { BINS_KEY, emptyBins } from './bins';
import { exportCSV, exportJSON, exportText, parseLayout, search } from './io';
import { LIBRARY_KEY, mergeLibrary, type LibraryEntry } from './library';
import { copyIds, copyUsage, linkItems, relink, remapLinks, setLink, syncLinks } from './links';
import { LAYOUT_VERSION, migrate } from './migrate';
import { addItem, applyDrop, duplicate, moveToHolding, newItem, removeSelection, rotate, updateItem } from './ops';
import { autoPlace, columnDims, columnTurned, countCopies, describeColumn, findItem, isItem, itemsOf, pairRule, pairStands, resolveDrop, validateLayout, type DragPayload, type ItemLike } from './rules';
import { loadEverything, STORE_KEY } from './storage';
import { fakeStorage, testRoom } from './testing';
import type { Column, Layout, SizedLayout } from './types';

const REAM: LibraryEntry = { id: 't-ream', label: 'Paper ream', w: 11, d: 8.5, h: 3, color: '#2563eb', stacks: true };
const LAMP: LibraryEntry = { id: 't-lamp', label: 'Lamp', w: 6, d: 6, h: 12, color: '#ca8a04' };
const CRATE: LibraryEntry = { id: 't-crate', label: 'Crate', w: 12, d: 12, h: 6, color: '#16a34a', stacks: true };
const LIB = [REAM, LAMP, CRATE];

/**
 * The test room with "smaller things on larger ones" switched off: these tests are about copies
 * stacking as copies, and with that rule on two reams would stand on each other either way.
 */
const base = (name?: string): SizedLayout => {
  const l = testRoom(name);
  l.settings.freeStack = false;
  return l;
};
const asItem = (p: Partial<ItemLike>): ItemLike => ({ kind: 'item', label: 'Thing', w: 10, d: 10, h: 2, color: '#475569', ...p });
/** Do these items stack as copies, each on the one before? */
const copiesStack = (items: Array<Partial<ItemLike>>) => items.every((t, i) => i === 0 || pairRule(base(), asItem(items[i - 1]), asItem(t)) === 'copies');
/** May this stack of items stay as it is? */
const itemStackStands = (items: ItemLike[]) => items.every((t, i) => i === 0 || pairStands(base(), items[i - 1], t));
const tier = (l: SizedLayout, i = 1) => l.units[0].shelves[i];
const itemsOn = (l: SizedLayout, i = 1) => tier(l, i).columns.filter((c): c is Column => isItem(c.things[0]));
function must<R extends { ok: boolean; layout: SizedLayout; reason?: string }>(r: R): R {
  if (!r.ok) throw new Error('expected ok, got: ' + r.reason);
  return r;
}
/** What dragging a saved item out of CUSTOM carries. */
const copyOf = (e: LibraryEntry): DragPayload => ({ kind: 'new-item', item: { label: e.label, w: e.w, d: e.d, h: e.h, color: e.color, link: e.id, ...(e.stacks ? { stacks: true } : {}) } });
/** A copy of a saved item as it is on a shelf. */
const copy = (e: LibraryEntry) => newItem({ label: e.label, w: e.w, d: e.d, h: e.h, color: e.color, link: e.id, ...(e.stacks ? { stacks: true } : {}) });
/** Put a copy on Tier 3, on the column given if it may go there. */
const put = (l: SizedLayout, e: LibraryEntry, onto?: string | null) => must(addItem(l, copy(e), tier(l).id, onto)).layout;
const errors = (l: SizedLayout) => validateLayout(l).filter((p) => p.level === 'error').map((p) => p.message);

describe('copies of a saved item stack on each other, where its "Copies stack" is on', () => {
  it('says which items may share a column: one always, more only as copies of one saved item with the option on', () => {
    expect(copiesStack([])).toBe(true);
    expect(copiesStack([{}])).toBe(true);
    expect(copiesStack([{ link: 'a', stacks: true }, { link: 'a', stacks: true }])).toBe(true);
    expect(copiesStack([{ link: 'a', stacks: true }, { link: 'b', stacks: true }])).toBe(false);
    expect(copiesStack([{ link: 'a' }, { link: 'a' }])).toBe(false);
    expect(copiesStack([{ stacks: true }, { stacks: true }])).toBe(false);
  });

  it('a click puts a copy on a stack of the same item while it has room, else beside it', () => {
    let l = base();
    for (let i = 0; i < 5; i++) l = must(applyDrop(l, copyOf(REAM), autoPlace(l, copyOf(REAM), tier(l).id))).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([5]);
    // 17" clear, 0.5" headroom: five reams are 15", a sixth would be 18"
    expect(columnDims(l, itemsOn(l)[0])).toEqual({ w: 11, d: 8.5, h: 15 });
    l = must(applyDrop(l, copyOf(REAM), autoPlace(l, copyOf(REAM), tier(l).id))).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length).sort((a, b) => a - b)).toEqual([1, 5]);
    expect(errors(l)).toEqual([]);
    // every copy has an ID of its own, bottom to top in the order they were placed
    const refs = itemsOn(l).flatMap((c) => itemsOf(c).map((x) => x.ref));
    expect(new Set(refs).size).toBe(6);
    expect(itemsOn(l).find((c) => itemsOf(c).length === 5)!.things.map((x) => x.ref)).toEqual(['I-001', 'I-002', 'I-003', 'I-004', 'I-005']);
  });

  it('with the option off, and across different saved items, a copy lands beside: nothing is stacked', () => {
    let l = put(base(), LAMP);
    l = put(l, LAMP, itemsOn(l)[0].id);
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([1, 1]);
    l = put(l, REAM);
    const ream = itemsOn(l).find((c) => itemsOf(c)[0].link === REAM.id)!;
    l = put(l, CRATE, ream.id);
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([1, 1, 1, 1]);
  });

  it('dropped on a stack of the same item it goes on top; on anything else it lands beside, or is refused with the reason when there is no room', () => {
    let l = put(base(), REAM);
    l = put(l, LAMP);
    const [ream, lamp] = [REAM, LAMP].map((e) => itemsOn(l).find((c) => itemsOf(c)[0].link === e.id)!);
    const on = resolveDrop(l, copyOf(REAM), { area: 'shelf', shelfId: tier(l).id, x: ream.x + 2, y: 2 });
    expect(on).toMatchObject({ ok: true, mode: 'stack', targetColumnId: ream.id });
    l = must(applyDrop(l, copyOf(REAM), on)).layout;
    expect(itemsOn(l).find((c) => c.id === ream.id)!.things).toHaveLength(2);
    // onto a different item, or a copy of another saved item onto this stack: it lands beside, on the shelf
    const beside = resolveDrop(l, copyOf(REAM), { area: 'shelf', shelfId: tier(l).id, x: lamp.x + 1, y: 11 });
    expect(beside).toMatchObject({ ok: true, mode: 'floor' });
    const crate = resolveDrop(l, copyOf(CRATE), { area: 'shelf', shelfId: tier(l).id, x: ream.x + 2, y: 5 });
    expect(crate).toMatchObject({ ok: true, mode: 'floor' });
    l = must(applyDrop(l, copyOf(CRATE), crate)).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length).sort((a, b) => a - b)).toEqual([1, 1, 2]);
    expect(errors(l)).toEqual([]);
    // with no room beside either, it is refused, and the reason says why it did not go on top
    let full = put(base(), LAMP);
    for (let i = 0; i < 4; i++) full = must(addItem(full, newItem({ label: 'Block', w: 16, d: 10, h: 10 }), tier(full).id)).layout;
    const [first] = itemsOn(full);
    const refused = resolveDrop(full, copyOf(REAM), { area: 'shelf', shelfId: tier(full).id, x: first.x + 1, y: 5 });
    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain('Only copies of one saved item stack, and only when its "Copies stack" is on');
  });

  it('a stack too tall for the shelf is refused; on the open top the open-top rule decides', () => {
    let l = base();
    for (let i = 0; i < 5; i++) l = put(l, REAM, itemsOn(l)[0]?.id);
    const [stack] = itemsOn(l);
    const r = resolveDrop(l, copyOf(REAM), { area: 'shelf', shelfId: tier(l).id, x: stack.x + 2, y: 14 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/tall/i);
  });

  it('one copy can be taken off a stack, and a whole stack moves, is duplicated and deleted as one', () => {
    let l = base();
    for (let i = 0; i < 3; i++) l = put(l, REAM, itemsOn(l)[0]?.id);
    const [stack] = itemsOn(l);
    const top = itemsOf(stack)[2];
    l = must(moveToHolding(l, { kind: 'item', itemId: top.id })).layout;
    expect(itemsOn(l)[0].things.map((x) => x.id)).toEqual(itemsOf(stack).slice(0, 2).map((x) => x.id));
    expect(l.holding.filter((c) => isItem(c.things[0])).map((c) => itemsOf(c).map((x) => x.id))).toEqual([[top.id]]);
    // duplicating the stack makes a second stack of new copies, each with a new ID
    l = must(duplicate(l, { kind: 'column', columnId: stack.id })).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([2, 2]);
    expect(new Set(itemsOn(l).flatMap((c) => itemsOf(c).map((x) => x.ref))).size).toBe(4);
    expect(countCopies(l).get(REAM.id)).toBe(5);
    l = must(removeSelection(l, { kind: 'column', columnId: stack.id })).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([2]);
    // one item of a stack deleted: the rest stay
    l = must(removeSelection(l, { kind: 'item', itemId: itemsOn(l)[0].things[0].id })).layout;
    expect(itemsOn(l).map((c) => itemsOf(c).length)).toEqual([1]);
  });

  it('Duplicate keeps to the stack that is selected: right above the copy, else beside its stack, never on another stack of the same item', () => {
    let l = base();
    const gap = l.settings.gap;
    const at = (x: number, y = 0) => (l = must(applyDrop(l, copyOf(REAM), resolveDrop(l, copyOf(REAM), { area: 'shelf', shelfId: tier(l).id, x, y }))).layout);
    /** Each column of items on Tier 3, left to right: where it stands and how many it holds. */
    const shape = (x: SizedLayout) => [...itemsOn(x)].sort((a, b) => a.x - b.x).map((c) => [c.x, itemsOf(c).length]);
    const column = (x: SizedLayout, id: string) => itemsOn(x).find((c) => c.id === id)!;
    // a ream alone on the left; a stack of two on the right, made last
    at(0);
    at(40);
    at(41, 5);
    const [left, right] = [...itemsOn(l)].sort((a, b) => a.x - b.x);
    expect(shape(l)).toEqual([[0, 1], [40, 2]]);

    // a ream that stands alone is selected as its column: the copy goes on it, and is selected there
    let r = must(duplicate(l, { kind: 'column', columnId: left.id }));
    expect(shape(r.layout)).toEqual([[0, 2], [40, 2]]);
    expect(r.select).toEqual({ kind: 'item', itemId: itemsOf(column(r.layout, left.id))[1].id });
    // one of a stack: right above it, on that stack
    r = must(duplicate(l, { kind: 'item', itemId: right.things[0].id }));
    expect(shape(r.layout)).toEqual([[0, 1], [40, 3]]);
    expect(r.select).toEqual({ kind: 'item', itemId: itemsOf(column(r.layout, right.id))[1].id });
    // the whole stack on the right: a new stack right beside it, not on the floor further left, not on the other ream
    r = must(duplicate(l, { kind: 'column', columnId: right.id }));
    expect(shape(r.layout)).toEqual([[0, 1], [40, 2], [40 + 11 + gap, 2]]);
    expect(r.select).toEqual({ kind: 'column', columnId: tier(r.layout).columns.find((c) => c.x === 40 + 11 + gap)!.id });

    // the left stack full (five reams are 15" of 16.5"): the copy stands beside it, though the stack on the right has room
    for (let i = 0; i < 4; i++) l = put(l, REAM, left.id);
    expect(shape(l)).toEqual([[0, 5], [40, 2]]);
    r = must(duplicate(l, { kind: 'item', itemId: left.things[0].id }));
    expect(r.reason).toBeUndefined();
    expect(shape(r.layout)).toEqual([[0, 5], [11 + gap, 1], [40, 2]]);
    expect(r.select).toEqual({ kind: 'column', columnId: tier(r.layout).columns.find((c) => c.x === 11 + gap)!.id });
    expect(errors(r.layout)).toEqual([]);

    // no room beside it on this shelf: it waits in the holding area, and says so; it still goes on no other stack
    for (let i = 0; i < 3; i++) l = must(addItem(l, newItem({ label: 'Block', w: 13, d: 10, h: 10 }), tier(l).id)).layout;
    expect(shape(l).length).toBe(5);
    r = must(duplicate(l, { kind: 'item', itemId: left.things[0].id }));
    expect(r.reason).toBe('No room on this shelf — the copy is in the holding area.');
    expect(shape(r.layout)).toEqual(shape(l));
    expect(r.layout.holding.filter((c) => isItem(c.things[0])).map((c) => [c.id, itemsOf(c).length])).toEqual([[(r.select as { columnId: string }).columnId, 1]]);
  });

  it('Rotate turns the whole stack, whichever copy is selected; the items keep their own sizes', () => {
    let l = base();
    for (let i = 0; i < 3; i++) l = put(l, REAM, itemsOn(l)[0]?.id);
    const [stack] = itemsOn(l);
    l = must(rotate(l, { kind: 'item', itemId: itemsOf(stack)[1].id })).layout;
    expect(columnTurned(itemsOn(l)[0])).toBe(true);
    expect(columnDims(l, itemsOn(l)[0])).toEqual({ w: 8.5, d: 11, h: 9 });
    expect(itemsOf(itemsOn(l)[0]).every((x) => x.w === 11 && x.d === 8.5)).toBe(true);
    expect(describeColumn(l, itemsOn(l)[0])).toBe('"Paper ream" ×3');
    l = must(rotate(l, { kind: 'column', columnId: stack.id })).layout;
    expect(columnTurned(itemsOn(l)[0])).toBe(false);
  });

  it('a stack that is not allowed (the option was switched off, or a file had it) is a problem to see; nothing is moved', () => {
    let l = base();
    for (let i = 0; i < 2; i++) l = put(l, REAM, itemsOn(l)[0]?.id);
    const off = syncLinks(l, [{ ...REAM, stacks: false }]);
    expect(itemsOn(off)[0].things).toHaveLength(2);
    expect(errors(off)).toHaveLength(1);
    expect(errors(off)[0]).toContain('only copies of one saved item whose "Copies stack" is on may be');
  });

  it('the list, the CSV, the file and the search each know every copy in a stack', () => {
    let l = base();
    for (let i = 0; i < 3; i++) l = put(l, REAM, itemsOn(l)[0]?.id);
    l = must(updateItem(l, itemsOn(l)[0].things[1].id, { contents: 'letterhead' })).layout;
    l = must(rotate(l, { kind: 'column', columnId: itemsOn(l)[0].id })).layout;
    const csv = exportCSV(l).split('\n');
    const rows = csv.filter((r) => r.includes('Paper ream'));
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.match(/I-00\d/)![0])).toEqual(['I-001', 'I-002', 'I-003']);
    expect(exportText(l)).toContain('Paper ream');
    expect(exportText(l)).toMatch(/×3|x3|3 /);
    const hits = search(l, 'letterhead');
    expect(hits).toHaveLength(1);
    expect(hits[0].select).toEqual({ kind: 'item', itemId: itemsOn(l)[0].things[1].id });
    expect(search(l, 'I-003')).toHaveLength(1);
    // the file reads back to the same thing
    const back = parseLayout(exportJSON(l, LIB));
    const col = back.layout.units[0].shelves[1].columns[0];
    expect(col).toEqual(itemsOn(l)[0]);
    expect(itemsOf(col).map((x) => [x.link, x.stacks])).toEqual([[REAM.id, true], [REAM.id, true], [REAM.id, true]]);
  });
});

const room = () => {
  let l = put(base(), REAM);
  l = put(l, REAM, itemsOn(l)[0].id);
  l = put(l, LAMP);
  l = must(addItem(l, newItem({ label: 'One-off', w: 5, d: 5, h: 5 }), tier(l).id)).layout;
  return l;
};


describe('copies follow their saved item', () => {
  it('a change to the saved item reaches every copy: name, size, colour and whether copies stack; the rest is the copy’s own', () => {
    let l = room();
    const [a] = itemsOn(l)[0].things;
    l = must(updateItem(l, a.id, { contents: 'A4', notes: 'top shelf' })).layout;
    const next = syncLinks(l, [{ ...REAM, label: 'Ream (A4)', h: 2.5, color: '#dc2626' }, LAMP]);
    const reams = itemsOn(next).flatMap((c) => itemsOf(c)).filter((x) => x.link === REAM.id);
    expect(reams.map((x) => [x.label, x.w, x.d, x.h, x.color, x.stacks])).toEqual([['Ream (A4)', 11, 8.5, 2.5, '#dc2626', true], ['Ream (A4)', 11, 8.5, 2.5, '#dc2626', true]]);
    expect(reams[0]).toMatchObject({ id: a.id, ref: a.ref, contents: 'A4', notes: 'top shelf' });
    // nothing else is touched, and nothing moves
    expect(itemsOn(next).map((c) => [c.id, c.x])).toEqual(itemsOn(l).map((c) => [c.id, c.x]));
    expect(itemsOn(next)[1]).toBe(itemsOn(l)[1]);
  });

  it('gives back the very same layout when everything agrees already', () => {
    const l = room();
    expect(syncLinks(l, LIB)).toBe(l);
    const gone = syncLinks(l, [LAMP]);
    expect(syncLinks(gone, [LAMP])).toBe(gone);
  });

  it('a copy whose saved item is gone keeps what it had and stops being a copy; a stack of them stays a stack that takes no more', () => {
    const l = syncLinks(room(), [LAMP]);
    const [stack] = itemsOn(l);
    expect(itemsOf(stack).map((x) => [x.label, x.h, x.link, x.stacks])).toEqual([['Paper ream', 3, undefined, true], ['Paper ream', 3, undefined, true]]);
    expect(itemStackStands(itemsOf(stack))).toBe(true);
    expect(copiesStack(itemsOf(stack))).toBe(false);
    expect(errors(l)).toEqual([]);
    // taken off the stack, it is an ordinary item
    const alone = syncLinks(must(moveToHolding(l, { kind: 'item', itemId: itemsOf(stack)[1].id })).layout, [LAMP]);
    expect(itemsOn(alone)[0].things.map((x) => 'stacks' in x)).toEqual([false]);
    expect(itemsOf(alone.holding[0]).map((x) => 'stacks' in x || 'link' in x)).toEqual([false]);
  });

  it('"Only this one" unlinks one copy; deleting a saved item and undoing that makes the same items copies again', () => {
    const l = room();
    const [a, b] = itemsOn(l)[0].things;
    const one = setLink(l, a.id, null);
    expect(findItem(one, a.id)!.item.link).toBeUndefined();
    expect(findItem(one, b.id)!.item.link).toBe(REAM.id);
    expect(copyIds(one, REAM.id)).toEqual([b.id]);

    const were = new Set(copyIds(l, REAM.id));
    const gone = syncLinks(l, [LAMP]);
    expect(copyIds(gone, REAM.id)).toEqual([]);
    const back = syncLinks(relink(gone, were, REAM.id), LIB);
    expect(back).toEqual(l);
  });

  it('counts the copies, per layout', () => {
    const a = { ...room(), name: 'Garage' };
    const b = { ...put(base(), REAM), name: 'Attic' };
    const c = base();
    expect(copyUsage([a, b, c], REAM.id).map((u) => [u.name, u.copies])).toEqual([['Garage', 2], ['Attic', 1]]);
    expect(copyUsage([a, b, c], LAMP.id).map((u) => [u.name, u.copies])).toEqual([['Garage', 1]]);
    expect([...countCopies(a)]).toEqual([[REAM.id, 2], [LAMP.id, 1]]);
  });

  it('a file’s copies point at the saved items as they are called here; a copy of something the file did not bring stands alone', () => {
    const theirs: LibraryEntry[] = [{ ...REAM, id: 'x-1' }, { ...LAMP, id: 'x-2', label: 'Desk lamp' }];
    let l = put(base(), theirs[0]);
    l = put(l, theirs[1]);
    l = put(l, { ...CRATE, id: 'x-gone' });
    // here, the ream is saved already (under another id); the desk lamp is new
    const merged = mergeLibrary([REAM], theirs);
    expect(merged.added).toBe(1);
    expect(merged.ids.get('x-1')).toBe(REAM.id);
    const lamp = merged.library.find((e) => e.label === 'Desk lamp')!;
    expect(merged.ids.get('x-2')).toBe(lamp.id);
    const here = syncLinks(remapLinks(l, merged.ids), merged.library);
    expect(itemsOn(here).map((c) => itemsOf(c)[0].link)).toEqual([REAM.id, lamp.id, undefined]);
    expect(itemsOn(here)[2].things[0]).toMatchObject({ label: 'Crate', h: 6 });
    expect('stacks' in itemsOn(here)[2].things[0]).toBe(false);
  });
});

/** Item columns the way version 4 wrote them. */
const v4Columns = (list: Layout['holding']) => list.map((c) => {
  const { kind: _kind, link: _link, stacks: _stacks, ...item } = itemsOf(c)[0];
  return { id: c.id, kind: 'item', x: c.x, item };
});

/** A layout of items only, written the way version 4 wrote it: one `item` to an item's column, no links, flush with the front, no rule about smaller things. */
function asV4(l: Layout): Record<string, unknown> {
  const { binTypes: _types, ...plain } = l as SizedLayout;
  const { freeStack: _free, ...settings } = l.settings;
  return { ...plain, settings, version: 4, units: l.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => ({ ...s, columns: v4Columns(s.columns) })) })), holding: v4Columns(l.holding) };
}

/** Three items on Tier 3 (a ream, a ream someone turned the old way, a one-off) and a lamp in holding. */
const v4 = () => {
  let l = base('Old room');
  const t = tier(l).id;
  l = must(addItem(l, newItem({ label: REAM.label, w: REAM.w, d: REAM.d, h: REAM.h, color: REAM.color, contents: 'A4' }), t)).layout;
  l = must(addItem(l, newItem({ label: REAM.label, w: REAM.d, d: REAM.w, h: REAM.h, color: REAM.color }), t)).layout;
  l = must(addItem(l, newItem({ label: 'One-off', w: 5, d: 5, h: 5 }), t)).layout;
  l = must(addItem(l, newItem({ label: LAMP.label, w: LAMP.w, d: LAMP.d, h: LAMP.h, color: LAMP.color }), null)).layout;
  return asV4(l);
};
type Old = { id: string; kind: string; x: number; item: { id: string; ref: string; label: string; w: number; d: number } };
const oldCols = (raw: Record<string, unknown>) => [...(raw.units as Array<{ shelves: Array<{ columns: Old[] }> }>).flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...(raw.holding as Old[])];
const newCols = (l: Layout) => [...l.units.flatMap((u) => u.shelves.flatMap((s) => s.columns)), ...l.holding];


describe('layout version 4 → 5: an item’s column holds a stack of items, and exact matches become copies', () => {
  it('the step itself changes only the shape: every item keeps its ID, its number, its place and its order; nothing is linked or turned', () => {
    const raw = v4();
    expect(raw.version).toBe(4);
    const now = migrate(structuredClone(raw)) as unknown as Layout;
    expect(now.version).toBe(6);
    expect(LAYOUT_VERSION).toBe(6);
    expect(now.lastRef).toEqual(raw.lastRef);
    expect(newCols(now).map((c) => [c.id, c.things.map((t) => t.kind), c.x, c.z])).toEqual(oldCols(raw).map((c) => [c.id, ['item'], c.x, 0]));
    expect(newCols(now).map((c) => itemsOf(c))).toEqual(oldCols(raw).map((c) => [{ kind: 'item', ...c.item }]));
    expect(JSON.stringify(newCols(now))).not.toMatch(/"turned"|"item":|"link"/);
  });

  it('a file written by a newer version is still refused', () => {
    expect(() => parseLayout(JSON.stringify({ ...v4(), version: 7 }))).toThrow('layout version 7; this one reads up to version 6');
  });

  it('linking: an exact match becomes a copy; one with width and depth changed over becomes a turned copy with the same footprint; the rest stand alone', () => {
    const now = linkItems(migrate(structuredClone(v4())) as unknown as Layout, LIB);
    const [exact, swapped, oneOff, lamp] = newCols(now);
    expect(itemsOf(exact)[0]).toMatchObject({ link: REAM.id, w: 11, d: 8.5, contents: 'A4' });
    expect(columnTurned(exact)).toBe(false);
    expect(itemsOf(swapped)[0]).toMatchObject({ link: REAM.id, w: 11, d: 8.5 });
    expect(columnTurned(swapped)).toBe(true);
    expect(itemsOf(oneOff)[0].link).toBeUndefined();
    expect(itemsOf(lamp)[0].link).toBe(LAMP.id);
    // the turned one takes the room it took before
    const before = sizedAs(migrate(structuredClone(v4())) as unknown as Layout);
    const after = sizedAs(now);
    expect(newCols(after).map((c) => columnDims(after, c))).toEqual(newCols(before).map((c) => columnDims(before, c)));
    // done once: a second pass has nothing to do
    expect(linkItems(now, LIB)).toBe(now);
  });

  describe('from what the browser holds', () => {
    let data: Map<string, string>;
    const raw = v4();
    beforeEach(() => {
      data = fakeStorage();
      data.set(STORE_KEY, JSON.stringify({ activeId: raw.id, layouts: [raw] }));
      data.set(BINS_KEY, JSON.stringify(emptyBins()));
      data.set(LIBRARY_KEY, JSON.stringify(LIB));
    });

    it('opens in today’s shape with its exact matches linked, and every ID, number, place and order as it was', () => {
      const r = loadEverything();
      expect(r.skipped).toEqual([]);
      expect(r.warning).toBeUndefined();
      const [now] = r.store.layouts;
      expect(now).toMatchObject({ id: raw.id, name: 'Old room', version: 6, lastRef: raw.lastRef });
      expect(newCols(now).map((c) => [c.id, c.x, itemsOf(c)[0].id, itemsOf(c)[0].ref])).toEqual(oldCols(raw).map((c) => [c.id, c.x, c.item.id, c.item.ref]));
      expect(newCols(now).map((c) => [itemsOf(c)[0].link, itemsOf(c)[0].stacks, columnTurned(c) || undefined])).toEqual([[REAM.id, true, undefined], [REAM.id, true, true], [undefined, undefined, undefined], [LAMP.id, undefined, undefined]]);
    });

    it('keeps the text saved before, under .before-v6, and writes today’s shape once: the next visit has nothing to do', () => {
      const original = data.get(STORE_KEY)!;
      const r = loadEverything();
      expect(data.get(STORE_KEY + '.before-v6')).toBe(original);
      expect((JSON.parse(data.get(STORE_KEY)!) as { layouts: Layout[] }).layouts[0]).toEqual(r.store.layouts[0]);
      const before = new Map(data);
      expect(loadEverything().store).toEqual(r.store);
      expect(data).toEqual(before);
      // the copy kept is what version 4 wrote, and still opens
      const kept = JSON.parse(data.get(STORE_KEY + '.before-v6')!) as { layouts: Array<{ version: number }> };
      expect(kept.layouts[0].version).toBe(4);
    });

    it('links nothing when there is no saved item to match, and unlinks nothing it did not link', () => {
      data.delete(LIBRARY_KEY);
      const [now] = loadEverything().store.layouts;
      expect(newCols(now).every((c) => itemsOf(c)[0].link === undefined && !columnTurned(c))).toBe(true);
    });

    it('a layout already brought up to date is not linked again: an item that only looks like a saved item stays an item of its own', () => {
      const first = loadEverything().store.layouts[0];
      const alone = setLink(first, newCols(first)[0].things[0].id, null);
      data.set(STORE_KEY, JSON.stringify({ activeId: alone.id, layouts: [alone] }));
      const [again] = loadEverything().store.layouts;
      expect(itemsOf(newCols(again)[0])[0].link).toBeUndefined();
      expect(itemsOf(newCols(again)[3])[0].link).toBe(LAMP.id);
    });
  });

  describe('from files', () => {
    it('a single-layout file from version 4 opens with its items as they were, linked to the saved items it carries', () => {
      const file = readImportFile(JSON.stringify({ ...v4(), binTypes: [], customLibrary: LIB }));
      if (file.kind !== 'layout') throw new Error('expected a layout file');
      const now = file.layout;
      expect(now.version).toBe(6);
      const raw = v4();
      expect(newCols(now).map((c) => [c.x, itemsOf(c)[0].label])).toEqual(oldCols(raw).map((c) => [c.x, c.item.label]));
      expect(newCols(now).map((c) => itemsOf(c)[0].link)).toEqual([REAM.id, REAM.id, undefined, LAMP.id]);
    });

    it('a version-3 backup (layouts of version 4) restores the same way; today’s backup is version 5 and carries "Copies stack"', () => {
      const raw = v4();
      const old = JSON.stringify({ schema: 'shelfvis-backup', version: 3, exportedAt: '2026-11-01T10:00:00.000Z', activeId: raw.id, layouts: [raw], bins: emptyBins(), customLibrary: LIB.map(({ stacks: _s, ...e }) => e) });
      const parsed = readImportFile(old);
      if (parsed.kind !== 'backup') throw new Error('expected a backup');
      const [now] = parsed.backup.layouts;
      expect(now.version).toBe(6);
      expect(newCols(now).map((c) => [itemsOf(c)[0].id, itemsOf(c)[0].ref])).toEqual(oldCols(raw).map((c) => [c.item.id, c.item.ref]));
      expect(newCols(now).map((c) => itemsOf(c)[0].link)).toEqual([REAM.id, REAM.id, undefined, LAMP.id]);

      const made = buildBackup({ activeId: now.id, layouts: [now] }, emptyBins(), LIB, { theme: 'light', view: { shelfId: null, depth: false }, add: {} as never }, new Date('2026-12-08T10:00:00Z'));
      expect(made.version).toBe(5);
      expect(made.customLibrary.find((e) => e.id === REAM.id)!.stacks).toBe(true);
      const round = readImportFile(JSON.stringify(made));
      if (round.kind !== 'backup') throw new Error('expected a backup');
      expect(round.backup.layouts[0]).toEqual(now);
      expect(round.backup.library).toEqual(LIB);
    });

    it('a backup from a newer version is refused', () => {
      expect(() => readImportFile(JSON.stringify({ schema: 'shelfvis-backup', version: 6, layouts: [], bins: emptyBins() }))).toThrow('backup version 6; this one reads up to version 5');
    });
  });
});

/** A plain layout seen with no bin sizes: enough for layouts that hold only items. */
function sizedAs(l: Layout): SizedLayout {
  return { ...l, binTypes: [] };
}
