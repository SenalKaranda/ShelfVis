import type { DragUI } from '../app/useDragController';
import { findShelf } from '../model/rules';
import { len } from '../model/units';
import type { SizedLayout } from '../model/types';

const pushes = (n: number) => (n ? ` · pushes ${n === 1 ? 'its neighbour' : `${n} neighbours`} aside` : '');

/** The label that follows the pointer during a drag and says what a drop here would do. */
export function DragGhost({ drag, layout }: { drag: DragUI; layout: SizedLayout }) {
  const target = drag.miniShelfId ? findShelf(layout, drag.miniShelfId) : null;
  return (
    <div className={'drag-ghost ' + (drag.result ? (drag.result.ok ? 'ok' : 'bad') : '')} style={{ left: drag.x + 16, top: drag.y + 18 }}>
      <b>{drag.label}{drag.turned && ', turned to fit'}</b>
      <span>
        {!drag.result
          ? 'Drop on the shelf, the room map, or Holding'
          : !drag.result.ok
            ? drag.result.reason
            : drag.where === 'hold'
              ? 'Put in holding'
              : drag.where === 'mini'
                ? `Send to ${target ? `${target.unit.name} › ${target.shelf.code}` : 'shelf'} · hold to open`
                : drag.result.mode === 'stack'
                  ? `Stack it here${drag.result.turnNote ? ', turned to fit' : ''}`
                  : `${len(drag.result.x ?? 0)} from the left${(drag.result.z ?? 0) > 1e-6 ? `, ${len(drag.result.z!)} back` : ''}${pushes(drag.result.moves?.length ?? 0)}`}
      </span>
      {drag.result?.ok && drag.result.aside && drag.where !== 'hold' && drag.where !== 'mini' && <span className="aside">{drag.result.aside} It goes beside it.</span>}
      {/* Aimed low at something whose top would take it: only the upper half of its top puts it there. */}
      {drag.result?.aimHigher && drag.where === 'stage' && <span className="aim">Aim at its top to stack it.</span>}
    </div>
  );
}
