import { useCallback, useEffect, useRef } from 'react';
import type { SizedLayout } from '../model/types';
import type { ShowToast } from './useToasts';

/**
 * "Deleted 3 bins · Undo": a message with a button that takes back the change
 * that was just made.
 *
 * The button must never undo anything else, so the message only lasts as long
 * as that change is the newest one: it goes away as soon as the layout changes
 * again (another edit, an undo or redo, another layout opened).
 *
 * @param layout the layout on screen
 * @param undo   undoes the newest change
 * @returns offerUndo(message): call it in the same event that commits the change
 */
export function useUndoToast(layout: SizedLayout, toast: ShowToast, dismiss: (id: number) => void, undo: () => void) {
  /** The message on offer, and the layout its change produced (null until that layout has rendered). */
  const offer = useRef<{ id: number; layout: SizedLayout | null } | null>(null);

  useEffect(() => {
    const o = offer.current;
    if (!o) return;
    if (o.layout === null) o.layout = layout;
    else if (o.layout !== layout) {
      dismiss(o.id);
      offer.current = null;
    }
  }, [layout, dismiss]);

  return useCallback(
    (msg: string) => {
      if (offer.current) dismiss(offer.current.id);
      const mine: { id: number; layout: SizedLayout | null } = { id: 0, layout: null };
      mine.id = toast(msg, 'info', {
        label: 'Undo',
        run: () => {
          // Still the newest change? (It always is while the message is up; this is the belt to that pair of braces.)
          if (offer.current !== mine) return;
          offer.current = null;
          undo();
        },
      });
      offer.current = mine;
    },
    [toast, dismiss, undo],
  );
}
