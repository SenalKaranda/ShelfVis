import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The heading of a part of the rail. It folds the part away and brings it back, and it stays at
 * the top of the rail while what is under it scrolls by.
 */
export function RailTitle({ label, folded, onFold, tone, children }: { label: ReactNode; folded: boolean; onFold: (folded: boolean) => void; tone?: 'err' | 'ok'; children?: ReactNode }) {
  return (
    <h2 className={'rail-title' + (tone ? ` ${tone}` : '')}>
      <button className="rail-fold" aria-expanded={!folded} onClick={() => onFold(!folded)}>
        {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        {label}
      </button>
      {children}
    </h2>
  );
}
