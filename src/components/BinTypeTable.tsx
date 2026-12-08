import { Trash2 } from 'lucide-react';
import type { BinType } from '../model/types';
import { InchField, MiniBin } from './ui';

/**
 * The table of bin sizes, one row per size. It is the same table in Setup → Bin sizes and in the
 * first-run setup; the caller holds the list and decides what a change does.
 *
 * With `counts` it also has the columns for a layout in use: stack overlap, how many are owned,
 * the colour, and how many the plan uses.
 */
export function BinTypeTable(p: {
  types: BinType[];
  /** `field` is set for free-typed text (code, name), where each keystroke is a change. */
  onChange: (t: BinType, patch: Partial<Omit<BinType, 'id'>>, what: string, field?: 'code' | 'name') => void;
  onRemove: (t: BinType) => void;
  /** Bins of each size in the plan, by type id. Giving it adds the columns described above. */
  counts?: Map<string, { total: number }>;
  /** What is wrong with a row, by type id: something to say under its code, or sizes that are missing. */
  problems?: Map<string, { code?: string; sizes?: boolean }>;
  /**
   * The list is still being written (the setup): a size of 0 is one that has not been typed yet.
   * Its field is empty, not "0", and emptying a field takes the size back to that.
   */
  blanks?: boolean;
  /** Told when a size field becomes readable or unreadable, so the form around the table can wait. */
  onValidity?: (key: string) => (ok: boolean) => void;
}) {
  const full = !!p.counts;
  /** A width, depth or height field. */
  const dim = (t: BinType, k: 'w' | 'd' | 'h', what: 'width' | 'depth' | 'height') => (
    <InchField name={what[0].toUpperCase() + what.slice(1)} value={p.blanks && !(t[k] > 0) ? null : t[k]} allowEmpty={p.blanks} onEmpty={() => p.onChange(t, { [k]: 0 }, `${t.code} ${what}`)}
      onCommit={(v) => p.onChange(t, { [k]: v }, `${t.code} ${what}`)} onValidity={p.onValidity?.(`${t.id}:${k}`)}
      error={p.problems?.get(t.id)?.sizes && !(t[k] > 0) ? 'Needed' : undefined} width={84} />
  );
  return (
    <div className="table-scroll">
      <table className="edit-table">
        <thead>
          <tr>
            <th></th><th>Code</th><th>Name</th><th>Width</th><th>Depth</th><th>Height</th>
            {full && <><th>Stack overlap</th><th>Owned</th><th>Colour</th><th>In plan</th></>}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {p.types.map((t) => {
            const problem = p.problems?.get(t.id)?.code;
            const called = t.code || t.name || 'this size';
            return (
              <tr key={t.id} data-bin-row={t.id}>
                <td><MiniBin color={t.color} w={t.w} h={t.h} /></td>
                <td>
                  <input className="w-code" value={t.code} aria-label="Code" aria-invalid={!!problem}
                    onChange={(e) => p.onChange(t, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }, 'code', 'code')} />
                  {problem && <span className="field-err">{problem}</span>}
                </td>
                <td><input value={t.name} onChange={(e) => p.onChange(t, { name: e.target.value }, 'name', 'name')} aria-label="Name" placeholder={p.blanks ? 'Optional' : undefined} /></td>
                <td>{dim(t, 'w', 'width')}</td>
                <td>{dim(t, 'd', 'depth')}</td>
                {/* height and overlap are checked against each other on commit (overlap < height) */}
                <td>{dim(t, 'h', 'height')}</td>
                {full && (
                  <>
                    <td><InchField value={t.overlap} allowZero onCommit={(overlap) => p.onChange(t, { overlap }, `${t.code} stack overlap`)} width={84} /></td>
                    <td><InchField value={t.owned} integer allowZero allowEmpty suffix="" placeholder="—" onEmpty={() => p.onChange(t, { owned: null }, 'owned')} onCommit={(owned) => p.onChange(t, { owned }, 'owned')} width={58} /></td>
                    <td><input type="color" value={t.color} onChange={(e) => p.onChange(t, { color: e.target.value }, 'colour')} aria-label="Colour" /></td>
                    <td className="num">{p.counts?.get(t.id)?.total ?? 0}</td>
                  </>
                )}
                <td><button className="btn-icon btn-danger-icon" onClick={() => p.onRemove(t)} title={`Delete ${called}`} aria-label={`Delete ${called}`}><Trash2 size={16} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
