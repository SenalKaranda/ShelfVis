/**
 * Copies and the saved items they follow.
 *
 * A custom item placed from the Custom library is a copy of a saved item: it names it
 * (CustomItem.link) and takes its label, size, colour, "Copies stack" and "Nothing goes on top of
 * it" from it. Those are kept on the copy as well, so that the rules, the drawing and every export work on a layout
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
import { allThings } from './rules';
import type { Column, CustomItem, Layout } from './types';

/** What a copy takes from its saved item. */
const FOLLOWED = ['label', 'w', 'd', 'h', 'color'] as const;

/** The layout with its columns changed by `change` (which returns the same column to leave it). The same layout comes back if none changed. */
function mapColumns<L extends Layout>(layout: L, change: (col: Column) => Column): L {
  let changed = false;
  const cols = (list: Column[]): Column[] => {
    let touched = false;
    const next = list.map((c) => {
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

/** The same, custom item by custom item. */
function mapItems<L extends Layout>(layout: L, change: (item: CustomItem, col: Column, index: number) => CustomItem): L {
  return mapColumns(layout, (col) => {
    const things = col.things.map((t, i) => (t.kind === 'item' ? change(t, col, i) : t));
    return things.every((t, i) => t === col.things[i]) ? col : { ...col, things };
  });
}

function unlinked(item: CustomItem): CustomItem {
  if (item.link === undefined && item.stacks === undefined) return item;
  const { link: _link, stacks: _stacks, ...rest } = item;
  return rest;
}

/** Was this item stacked as a copy: is the thing right under it or right on it a copy of the same saved item, marked as stacking? */
function stackedAsCopy(item: CustomItem, col: Column, index: number): boolean {
  if (item.stacks !== true) return false;
  return [col.things[index - 1], col.things[index + 1]].some((n) => n?.kind === 'item' && n.stacks === true && n.link === item.link);
}

/**
 * Make every copy say what its saved item says: label, size, colour, whether copies stack and
 * whether anything goes on top. A copy whose saved item is gone stops being one (it keeps what it
 * last had, and is an item of its own).
 * Nothing moves. The same layout comes back when everything agreed already.
 */
export function syncLinks<L extends Layout>(layout: L, library: ReadonlyArray<LibraryEntry>): L {
  const byId = new Map(library.map((e) => [e.id, e]));
  return mapItems(layout, (item, col, index) => {
    const entry = item.link === undefined ? undefined : byId.get(item.link);
    if (!entry) {
      // On or under another of its kind, what was a copy keeps the mark that it was stacked as one: the stack stands (rules, pairStands).
      const stacked = stackedAsCopy(item, col, index);
      if (item.link === undefined && (item.stacks === undefined || stacked)) return item;
      const { link: _link, stacks: _stacks, ...rest } = item;
      return stacked ? { ...rest, stacks: true } : rest;
    }
    const stacks = entry.stacks === true;
    const noTop = entry.noTop === true;
    if (FOLLOWED.every((k) => item[k] === entry[k]) && (item.stacks === true) === stacks && (item.noTop === true) === noTop) return item;
    const { stacks: _was, noTop: _top, ...rest } = item;
    return { ...rest, label: entry.label, w: entry.w, d: entry.d, h: entry.h, color: entry.color, ...(stacks ? { stacks: true } : {}), ...(noTop ? { noTop: true } : {}) };
  });
}

/**
 * For a layout from before copies followed their saved item (layout version 4 and earlier): every
 * item that is exactly a saved item (the same label, size and colour, as `sameTemplate` has it)
 * becomes a copy of it. So does one that matches with its width and depth changed over: that is
 * a copy someone turned, when turning rewrote the item's size, and it is linked standing turned,
 * with the footprint it had. Everything else stays an item of its own. (In such a layout every
 * item stands alone in its column.)
 */
export function linkItems<L extends Layout>(layout: L, library: ReadonlyArray<LibraryEntry>): L {
  if (!library.length) return layout;
  const twin = (it: Pick<CustomItem, 'label' | 'w' | 'd' | 'h' | 'color'>) => library.find((e) => sameTemplate(e, it));
  return mapColumns(layout, (col) => {
    const [it] = col.things;
    if (col.things.length !== 1 || it.kind !== 'item' || it.link !== undefined) return col;
    const exact = twin(it);
    if (exact) return { ...col, things: [{ ...it, link: exact.id }] };
    const swapped = it.turned ? undefined : twin({ ...it, w: it.d, d: it.w });
    if (swapped) return { ...col, things: [{ ...it, w: it.d, d: it.w, link: swapped.id, turned: true }] };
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
  for (const t of allThings(layout)) if (t.kind === 'item' && t.link === link) out.push(t.id);
  return out;
}

/** Where the copies of a saved item are: each layout that has any, with how many. */
export function copyUsage(layouts: ReadonlyArray<Layout>, link: string): Array<{ id: string; name: string; copies: number }> {
  return layouts.flatMap((l) => {
    const copies = copyIds(l, link).length;
    return copies ? [{ id: l.id, name: layoutName(l), copies }] : [];
  });
}
