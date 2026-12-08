import { AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignHorizontalSpaceBetween } from 'lucide-react';
import { alignShelf, type Alignment } from '../model/ops';
import type { Shelf } from '../model/types';
import type { Api } from './Inspector';

const WAYS: Array<{ how: Alignment; label: string; hint: string; Icon: typeof AlignHorizontalJustifyStart }> = [
  { how: 'left', label: 'Push all left', hint: 'Close the gaps and move everything against the left end', Icon: AlignHorizontalJustifyStart },
  { how: 'center', label: 'Center', hint: 'Close the gaps and put everything in the middle of the shelf', Icon: AlignHorizontalJustifyCenter },
  { how: 'right', label: 'Push all right', hint: 'Close the gaps and move everything against the right end', Icon: AlignHorizontalJustifyEnd },
  { how: 'spread', label: 'Spread evenly', hint: 'First at the left end, last at the right end, equal spaces between', Icon: AlignHorizontalSpaceBetween },
];

/**
 * Line up everything on the shelf in view: left, center, right, or spread out.
 * The order along the shelf is kept, and each press is one undo step.
 */
export function AlignGroup({ api, shelf }: { api: Api; shelf: Shelf }) {
  const empty = shelf.columns.length === 0;
  return (
    <div className="seg" role="group" aria-label="Line up everything on this shelf">
      {WAYS.map(({ how, label, hint, Icon }) => (
        <button key={how} className="btn-icon btn-sm" disabled={empty} aria-label={label}
          title={empty ? `${label}: nothing on this shelf yet` : `${label}\n${hint}. The order stays the same.`}
          onClick={() => api.run(alignShelf(api.layout, shelf.id, how))}>
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}
