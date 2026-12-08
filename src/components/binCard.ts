import type { PointerEvent } from 'react';
import type { StartDrag } from '../app/useDragController';
import { groupLabel } from '../model/catalog';
import { fmt, len, unitWord } from '../model/units';
import type { BinType } from '../model/types';

/** How many of a bin size the plan uses. */
export type BinCount = { placed: number; holding: number; total: number };

const NONE: BinCount = { placed: 0, holding: 0, total: 0 };

/** Clicks on the cards are handled by onClick, not by the drag controller. */
const NO_CLICK = () => {};

/**
 * What every card of a bin size does, wherever it is listed (ADD for the built-in lines, CUSTOM
 * for the owner's own): click to add one to the shelf in view, drag it onto the shelf, the depth
 * strip, a shelf on the room map or holding, and say how many the plan uses, out of how many
 * owned when that is known.
 */
export function binCard(t: BinType, counts: Map<string, BinCount>, onStartDrag: StartDrag, onAdd: (typeId: string) => void) {
  const n = counts.get(t.id) ?? NONE;
  const over = t.owned !== null && n.total > t.owned;
  const tally = `${n.total} in the plan (${n.placed} on shelves, ${n.holding} in holding)${t.owned === null ? '' : `, ${t.owned} owned`}${over ? `: ${n.total - t.owned!} more needed` : ''}`;
  const group = groupLabel(t.group);
  return {
    /** "9", or "9/6" when the number owned is known. */
    count: `${n.total}${t.owned === null ? '' : `/${t.owned}`}`,
    /** For the card's class: more planned than owned, or none planned. */
    state: over ? ' over' : n.total === 0 ? ' none' : '',
    dims: `${fmt(t.w)}×${fmt(t.d)}×${fmt(t.h)}`,
    props: {
      'data-bin-type': t.id,
      onPointerDown: (e: PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        onStartDrag(e, { kind: 'new-bin', typeId: t.id }, t.w / 2, NO_CLICK);
      },
      // A real click handler, so mouse, Enter/Space and assistive tech all add the same way.
      onClick: () => onAdd(t.id),
      'aria-label': `Add ${t.code} bin (${group}), ${fmt(t.w)} by ${fmt(t.d)} by ${fmt(t.h)} ${unitWord()}. ${tally}`,
      title: `${t.name} · ${group}\n${len(t.w)} wide × ${len(t.d)} deep × ${len(t.h)} tall\n${tally}\nDrag onto the shelf, or click to add it to this shelf: on a matching stack while one has room, else in a new column.`,
    },
  };
}
