/**
 * Copies and the saved items they follow.
 *
 * A custom item placed from the Custom library is a copy of a saved item: it names it
 * (CustomItem.link) and takes its label, size, colour and "Copies stack" from it. Those four are
 * kept on the copy as well, so that the rules, the drawing and every export work on a layout
 * alone, and a file opens anywhere. What keeps the two the same is here: `syncLinks` rewrites
 * the copies of a layout from the library, and is run whenever either may have changed (the app
 * starts, the library changes here or in another tab, a file comes in, an undo brings back what
 * was on the shelves before a saved item changed).
 *
 * Nothing here is part of a layout's undo history: like a bin size, a saved item is the same in
 * every layout, and changing it is not a change made to one of them.
 */
import { layoutName } from './defaults';
import { sameTemplate, type LibraryEntry } from './library';
import { allColumns } from './rules';
import type { Column, CustomItem, ItemColumn, Layout } from './types';

/** What a copy takes from its saved item. */
const FOLLOWED = ['label', 'w', 'd', 'h', 'color'] as const;

/** The layout with its item columns changed by `change` (which returns the same column to leave it). The same layout comes back if none changed. */
function mapItemColumns<L extends Layout>(layout: L, change: (col: ItemColumn) => ItemColumn): L {
  let changed = false;
  const cols = (list: Column[]): Column[] => {
    let touched = false;
    const next = list.map((c) => {
      if (c.kind !== 'item') return c;
      const n = change(c);
      if (n !== c) touched = true;
      return n;
    });
    if (touched) changed = true;
    return touched ? next : list;
  };
  const units = layout.units.map((u) => {
    const shelves = u.shelves.map((s) => {
      const columns = cols(s.columns);
      return columns === s.columns ? s : { ...s, columns };
    });
    return shelves.every((s, i) => s === u.shelves[i]) ? u : { ...u, shelves };
  });
  const holding = cols(layout.holding);
  return changed ? { ...layout, units, holding } : layout;
}

/** The same, item by item. */
function mapItems<L extends Layout>(layout: L, change: (item: CustomItem, col: ItemColumn) => CustomItem): L {
  return mapItemColumns(layout, (col) => {
    const items = col.items.map((it) => change(it, col));
    return items.every((it, i) => it === col.items[i]) ? col : { ...col, items };
  });
}

function unlinked(item: CustomItem): CustomItem {
  if (item.link === undefined && item.stacks === undefined) return item;
  const { link: _link, stacks: _stacks, ...rest } = item;
  return rest;
}

/**
 * Make every copy say what its saved item says: label, size, colour and whether copies stack. A
 * copy whose saved item is gone stops being one (it keeps what it last had, and is an item of its own).
 * Nothing moves. The same layout comes back when everything agreed already.
 */
export function syncLinks<L extends Layout>(layout: L, library: ReadonlyArray<LibraryEntry>): L {
  const byId = new Map(library.map((e) => [e.id, e]));
  return mapItems(layout, (item, col) => {
    const entry = item.link === undefined ? undefined : byId.get(item.link);
    if (!entry) {
      // In a stack, what was a copy keeps the mark that it was stacked as one: the stack stands (rules, itemStackStands).
      const stacked = col.items.length > 1 && item.stacks === true;
      if (item.link === undefined && (item.stacks === undefined || stacked)) return item;
      const { link: _link, stacks: _stacks, ...rest } = item;
      return stacked ? { ...rest, stacks: true } : rest;
    }
    const stacks = entry.stacks === true;
    if (FOLLOWED.every((k) => item[k] === entry[k]) && (item.stacks === true) === stacks) return item;
    const { stacks: _was, ...rest } = item;
    return { ...rest, label: entry.label, w: entry.w, d: entry.d, h: entry.h, color: entry.color, ...(stacks ? { stacks: true } : {}) };
  });
}

/**
 * For a layout from before copies followed their saved item (layout version 4 and earlier): every
 * item that is exactly a saved item (the same label, size and colour, as `sameTemplate` has it)
 * becomes a copy of it. So does one that matches with its width and depth changed over: that is
 * a copy someone turned, when turning rewrote the item's size, and it is linked standing turned,
 * with the footprint it had. Everything else stays an item of its own.
 */
export function linkItems<L extends Layout>(layout: L, library: ReadonlyArray<LibraryEntry>): L {
  if (!library.length) return layout;
  const twin = (it: Pick<CustomItem, 'label' | 'w' | 'd' | 'h' | 'color'>) => library.find((e) => sameTemplate(e, it));
  return mapItemColumns(layout, (col) => {
    if (col.items.length !== 1 || col.items[0].link !== undefined) return col;
    const [it] = col.items;
    const exact = twin(it);
    if (exact) return { ...col, items: [{ ...it, link: exact.id }] };
    const swapped = col.turned ? undefined : twin({ ...it, w: it.d, d: it.w });
    if (swapped) return { ...col, items: [{ ...it, w: it.d, d: it.w, link: swapped.id }], turned: true };
    return col;
  });
}

/**
 * Point the copies of a layout that came with a library of its own (a file) at the saved items
 * as they are called here: `ids` is what mergeLibrary said each of the file's entries became. A
 * copy of something the file did not bring stops being a copy.
 */
export function remapLinks<L extends Layout>(layout: L, ids: ReadonlyMap<string, string>): L {
  return mapItems(layout, (item) => {
    if (item.link === undefined) return item;
    const to = ids.get(item.link);
    return to === undefined ? unlinked(item) : to === item.link ? item : { ...item, link: to };
  });
}

/** One item stops following its saved item ("Only this one"), or starts following one (`link` given). Its size and the rest are then whatever syncLinks makes them. */
export function setLink<L extends Layout>(layout: L, itemId: string, link: string | null): L {
  return mapItems(layout, (item) => (item.id !== itemId ? item : link === null ? unlinked(item) : { ...item, link }));
}

/** Make these items (by id) copies of a saved item again: what undoing its deletion does. */
export function relink<L extends Layout>(layout: L, itemIds: ReadonlySet<string>, link: string): L {
  return mapItems(layout, (item) => (itemIds.has(item.id) && item.link === undefined ? { ...item, link } : item));
}

/** The ids of the copies of a saved item in a layout. */
export function copyIds(layout: Layout, link: string): string[] {
  const out: string[] = [];
  for (const c of allColumns(layout)) if (c.kind === 'item') for (const it of c.items) if (it.link === link) out.push(it.id);
  return out;
}

/** Where the copies of a saved item are: each layout that has any, with how many. */
export function copyUsage(layouts: ReadonlyArray<Layout>, link: string): Array<{ id: string; name: string; copies: number }> {
  return layouts.flatMap((l) => {
    const copies = copyIds(l, link).length;
    return copies ? [{ id: l.id, name: layoutName(l), copies }] : [];
  });
}
