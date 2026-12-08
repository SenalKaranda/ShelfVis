import { Copy, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LidChoice, MyBin } from '../model/bins';
import { len } from '../model/units';
import { LengthField, MiniBin } from './ui';

/** A row of the table: a size, and how many of it are owned where that is shown. */
export type BinRow = MyBin & { owned?: number | null };

/** A code as it may be typed: capitals, no spaces, six characters at most. */
export const cleanCode = (text: string) => text.toUpperCase().replace(/\s+/g, '').slice(0, 6);

/**
 * The table of bin sizes, one row per size. Three uses:
 *
 *  - the setup's bins step (`blanks`): a list that is still being written, with nothing but code,
 *    name and sizes;
 *  - Custom bins in Setup → Bins (`counts`): everything can be changed, and a row can be deleted;
 *  - a catalog line in Setup → Bins (`counts` and `fixed`): code, name and sizes are the
 *    catalog's and are only shown. How many are owned and the colour can still be set, and a row
 *    can be copied to Custom bins.
 *
 * The caller holds the list and decides what a change does.
 */
export function BinTypeTable(p: {
  types: ReadonlyArray<BinRow>;
  /** `field` is set for free-typed text (code, name), where each keystroke is a change. */
  onChange?: (t: BinRow, patch: Partial<Omit<MyBin, 'id'>>, what: string, field?: 'code' | 'name') => void;
  onRemove?: (t: BinRow) => void;
  /** Bins of each size in the plan, by type id. Giving it adds the columns for sizes in use: stack overlap, owned, colour, in plan. */
  counts?: Map<string, { total: number }>;
  /** What the "In plan" number's hover says, by type id: how many each layout has. Only where there are other layouts. */
  inPlan?: (typeId: string) => string;
  /** What is wrong with a row, by type id: something to say under its code, or sizes that are missing. */
  problems?: Map<string, { code?: string; sizes?: boolean }>;
  /** Something to know about a row that is not wrong with it, by type id. Said under its code. */
  notes?: Map<string, string>;
  /**
   * The list is still being written (the setup): a size of 0 is one that has not been typed yet.
   * Its field is empty, not "0", and emptying a field takes the size back to that.
   */
  blanks?: boolean;
  /** Told when a size field becomes readable or unreadable, so the form around the table can wait. */
  onValidity?: (key: string) => (ok: boolean) => void;
  /** Code, name and sizes cannot be changed (a catalog line). */
  fixed?: boolean;
  /**
   * What is wrong with a code as it is being typed, for a list where a code that is not usable
   * must never be saved: the field shows the complaint and keeps the last good code until it is fixed.
   */
  checkCode?: (t: BinRow, code: string) => string | undefined;
  onOwned?: (t: BinRow, owned: number | null) => void;
  onColor?: (t: BinRow, color: string) => void;
  /** Copy a catalog size to Custom bins. */
  onCopy?: (t: BinRow) => void;
  /**
   * The "Stacks with" column: which other sizes take the same lid, so may be in one stack where a
   * layout allows that. For the Custom bins a choice (`choices`, `value`, `onSet`); for a catalog
   * line what the maker says, as text (`said`).
   */
  lids?: {
    choices?: (t: BinRow) => LidChoice[];
    value?: (t: BinRow) => string;
    onSet?: (t: BinRow, value: string) => void;
    said?: (t: BinRow) => string;
  };
}) {
  const full = !!p.counts;
  /** A width, depth or height field. */
  const dim = (t: BinRow, k: 'w' | 'd' | 'h', what: 'width' | 'depth' | 'height') =>
    p.fixed ? (
      <span className="fixed-size">{len(t[k])}</span>
    ) : (
      <LengthField name={what[0].toUpperCase() + what.slice(1)} value={p.blanks && !(t[k] > 0) ? null : t[k]} allowEmpty={p.blanks} onEmpty={() => p.onChange?.(t, { [k]: 0 }, `${t.code} ${what}`)}
        onCommit={(v) => p.onChange?.(t, { [k]: v }, `${t.code} ${what}`)} onValidity={p.onValidity?.(`${t.id}:${k}`)}
        error={p.problems?.get(t.id)?.sizes && !(t[k] > 0) ? 'Needed' : undefined} width={84} />
    );
  return (
    <div className="table-scroll">
      <table className={'edit-table' + (p.fixed ? ' fixed-rows' : '')}>
        <thead>
          <tr>
            <th></th><th>Code</th><th>Name</th><th>Width</th><th>Depth</th><th>Height</th>
            {full && <><th>Stack overlap</th><th title="A bin with a flat top (a lid) can carry anything that is no wider and no deeper than it is. Without one, only bins of the same size go on it.">Flat top</th>{p.lids && <th title="Sizes that take the same lid, so can be in one stack. It counts only in a layout whose Placement rules allow stacking boxes that share a lid.">Stacks with</th>}<th>Owned</th><th>Colour</th><th>In plan</th></>}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {p.types.map((t) => {
            const problem = p.problems?.get(t.id)?.code;
            const note = p.notes?.get(t.id);
            const called = t.code || t.name || 'this size';
            return (
              <tr key={t.id} data-bin-row={t.id}>
                <td><MiniBin color={t.color} w={t.w} h={t.h} /></td>
                <td>
                  {p.fixed ? (
                    <span className="fixed-code">{t.code}</span>
                  ) : p.checkCode ? (
                    <CodeField value={t.code} check={(code) => p.checkCode!(t, code)} onCommit={(code) => p.onChange?.(t, { code }, 'code', 'code')} />
                  ) : (
                    <>
                      <input className="w-code" value={t.code} aria-label="Code" aria-invalid={!!problem} onChange={(e) => p.onChange?.(t, { code: cleanCode(e.target.value) }, 'code', 'code')} />
                      {problem && <span className="field-err">{problem}</span>}
                    </>
                  )}
                  {note && !problem && <span className="field-note">{note}</span>}
                </td>
                <td>
                  {p.fixed ? <span className="fixed-name">{t.name}</span> : (
                    <input value={t.name} onChange={(e) => p.onChange?.(t, { name: e.target.value }, 'name', 'name')} aria-label="Name" placeholder={p.blanks ? 'Optional' : undefined} />
                  )}
                </td>
                <td>{dim(t, 'w', 'width')}</td>
                <td>{dim(t, 'd', 'depth')}</td>
                {/* height and overlap are checked against each other on commit (overlap < height) */}
                <td>{dim(t, 'h', 'height')}</td>
                {full && (
                  <>
                    <td>
                      {p.fixed ? <span className="fixed-size">{len(t.overlap)}</span> : (
                        <LengthField name="Stack overlap" value={t.overlap} allowZero onCommit={(overlap) => p.onChange?.(t, { overlap }, `${t.code} stack overlap`)} width={84} />
                      )}
                    </td>
                    <td data-flat-top="" className="num">
                      {p.fixed ? <span className="fixed-size">{t.flatTop ? 'yes' : '—'}</span> : (
                        <input type="checkbox" checked={!!t.flatTop} aria-label={`${called} has a flat top: things can go on it`} onChange={(e) => p.onChange?.(t, { flatTop: e.target.checked }, `the top of ${called}`)} />
                      )}
                    </td>
                    {p.lids && (
                      <td data-stacks-with="">
                        {p.lids.choices ? (
                          <select className="w-lid" aria-label={`${called} stacks with`} value={p.lids.value?.(t) ?? ''} onChange={(e) => p.lids!.onSet?.(t, e.target.value)}>
                            {p.lids.choices(t).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                          </select>
                        ) : (
                          <span className="fixed-size">{p.lids.said?.(t) || '—'}</span>
                        )}
                      </td>
                    )}
                    <td><LengthField name={`How many ${t.code} you own`} value={t.owned ?? null} integer allowZero allowEmpty suffix="" placeholder="—" onEmpty={() => p.onOwned?.(t, null)} onCommit={(owned) => p.onOwned?.(t, owned)} width={58} /></td>
                    <td><input type="color" value={t.color} onChange={(e) => p.onColor?.(t, e.target.value)} aria-label="Colour" /></td>
                    <td className="num" title={p.inPlan?.(t.id)} data-in-plan="">{p.counts?.get(t.id)?.total ?? 0}</td>
                  </>
                )}
                <td className="nowrap">
                  {p.onCopy && (
                    <button className="btn btn-sm btn-ghost" onClick={() => p.onCopy!(t)} title={`Make a copy of ${t.code} under Custom bins, to correct where your bin differs from the listing`} aria-label={`Copy ${t.code} to Custom bins`}>
                      <Copy size={14} /> Copy to Custom bins
                    </button>
                  )}
                  {p.onRemove && <button className="btn-icon btn-danger-icon" onClick={() => p.onRemove!(t)} title={`Delete ${called}`} aria-label={`Delete ${called}`}><Trash2 size={16} /></button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A code that is saved only while it can be used. What is typed stays in the field; a code that
 * cannot be used (empty, or taken) is said so under it and is not saved, and leaving the field
 * like that puts the saved code back.
 */
function CodeField({ value, check, onCommit }: { value: string; check: (code: string) => string | undefined; onCommit: (code: string) => void }) {
  const [text, setText] = useState(value);
  // oxlint-disable-next-line react/set-state-in-effect -- the field keeps its own text while typing; a new code from outside (another tab, an undo) replaces it
  useEffect(() => setText(value), [value]);
  const problem = text === value ? undefined : check(text);
  return (
    <>
      <input className="w-code" value={text} aria-label="Code" aria-invalid={!!problem}
        onChange={(e) => {
          const next = cleanCode(e.target.value);
          setText(next);
          if (next !== value && !check(next)) onCommit(next);
        }}
        onBlur={() => problem && setText(value)}
        onKeyDown={(e) => {
          // Esc undoes a code that cannot be used; otherwise it is left for the dialog.
          if (e.key !== 'Escape' || !problem) return;
          e.preventDefault();
          e.stopPropagation();
          setText(value);
        }} />
      {problem && <span className="field-err">{problem}</span>}
    </>
  );
}
