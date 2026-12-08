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
  /** What is wrong with a row, by type id, said under its code. */
  problems?: Map<string, string>;
  /** Told when a size field becomes readable or unreadable, so the form around the table can wait. */
  onValidity?: (key: string) => (ok: boolean) => void;
}) {
  const full = !!p.counts;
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
            const problem = p.problems?.get(t.id);
            return (
              <tr key={t.id}>
                <td><MiniBin color={t.color} w={t.w} h={t.h} /></td>
                <td>
                  <input className="w-code" value={t.code} aria-label="Code" aria-invalid={!!problem}
                    onChange={(e) => p.onChange(t, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }, 'code', 'code')} />
                  {problem && <span className="field-err">{problem}</span>}
                </td>
                <td><input value={t.name} onChange={(e) => p.onChange(t, { name: e.target.value }, 'name', 'name')} aria-label="Name" /></td>
                <td><InchField value={t.w} onCommit={(w) => p.onChange(t, { w }, `${t.code} width`)} onValidity={p.onValidity?.(`${t.id}:w`)} width={84} /></td>
                <td><InchField value={t.d} onCommit={(d) => p.onChange(t, { d }, `${t.code} depth`)} onValidity={p.onValidity?.(`${t.id}:d`)} width={84} /></td>
                {/* height and overlap are checked against each other on commit (overlap < height) */}
                <td><InchField value={t.h} onCommit={(h) => p.onChange(t, { h }, `${t.code} height`)} onValidity={p.onValidity?.(`${t.id}:h`)} width={84} /></td>
                {full && (
                  <>
                    <td><InchField value={t.overlap} allowZero onCommit={(overlap) => p.onChange(t, { overlap }, `${t.code} stack overlap`)} width={84} /></td>
                    <td><InchField value={t.owned} integer allowZero allowEmpty suffix="" placeholder="—" onEmpty={() => p.onChange(t, { owned: null }, 'owned')} onCommit={(owned) => p.onChange(t, { owned }, 'owned')} width={58} /></td>
                    <td><input type="color" value={t.color} onChange={(e) => p.onChange(t, { color: e.target.value }, 'colour')} aria-label="Colour" /></td>
                    <td className="num">{p.counts?.get(t.id)?.total ?? 0}</td>
                  </>
                )}
                <td><button className="btn-icon btn-danger-icon" onClick={() => p.onRemove(t)} title={`Delete ${t.code}`} aria-label={`Delete ${t.code}`}><Trash2 size={16} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
