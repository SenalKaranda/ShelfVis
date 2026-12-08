import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { defaultLayout, layoutName, uid } from '../model/defaults';
import { exportCSV, exportJSON, exportText, parseLayout } from '../model/io';
import { libraryFromFile, mergeLibrary, type LibraryEntry } from '../model/library';
import { ImportError } from '../model/migrate';
import {
  addBinType, addItem, addShelf, addUnit, moveShelf, newItem, removeBinType, removeShelf, removeUnit, touch, updateBinType, updateShelf, updateUnit,
} from '../model/ops';
import { countBins, showsIds, type Problem } from '../model/rules';
import { clearSkipped, readSkipped } from '../model/storage';
import type { BinType, CodeStyle, CustomItem, Layout, Settings } from '../model/types';
import { download, slug, stamp, type VisualScope } from '../render/download';
import type { Api } from './Inspector';
import { InchField, MiniBin, Modal, Swatches, TextField } from './ui';

// ---------------------------------------------------------------------------
// Confirm
// ---------------------------------------------------------------------------

export interface ConfirmSpec {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function ConfirmModal({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  return (
    <Modal
      title={spec.title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className={spec.danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={() => { spec.onConfirm(); onClose(); }}>{spec.confirm}</button>
        </>
      }
    >
      {spec.body}
    </Modal>
  );
}

/**
 * Tracks which inch fields of a form currently hold unreadable text, so the
 * form can refuse to submit instead of silently using the previous value.
 */
function useFormValidity() {
  const bad = useRef(new Set<string>());
  const [invalid, setInvalid] = useState(false);
  return {
    invalid,
    /** True when something is invalid right now (includes a field that failed during this very event). */
    check: () => bad.current.size > 0,
    field: (name: string) => (ok: boolean) => {
      if (ok) bad.current.delete(name);
      else bad.current.add(name);
      setInvalid(bad.current.size > 0);
    },
  };
}

/** "1 unit", "4 units". */
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function ProblemList({ problems }: { problems: Problem[] }) {
  return (
    <ul className="problems">
      {problems.slice(0, 12).map((p, i) => <li key={i} className={p.level}>{p.message}</li>)}
      {problems.length > 12 && <li className="muted">…and {problems.length - 12} more</li>}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Bin types
// ---------------------------------------------------------------------------

export function BinTypesModal({ api, onClose, confirm }: { api: Api; onClose: () => void; confirm: (c: ConfirmSpec) => void }) {
  const { layout } = api;
  const counts = countBins(layout);
  // `field` marks free-typed text (code, name): its keystrokes merge into one undo step.
  const set = (id: string, patch: Partial<Omit<BinType, 'id'>>, what: string, field?: string) =>
    api.commitChecked(updateBinType(layout, id, patch), what, field && `${id}:${field}`);

  function remove(t: BinType) {
    const n = counts.get(t.id)?.total ?? 0;
    const doIt = () => api.commitUndoable(removeBinType(layout, t.id), n ? `Deleted ${t.code} and its ${n} bin${n === 1 ? '' : 's'}` : `Deleted bin size ${t.code}`);
    if (!n) return doIt();
    confirm({
      title: `Delete ${t.code} bins?`,
      body: <p>{n} {t.code} bin{n === 1 ? ' is' : 's are'} in this layout. Deleting the type removes {n === 1 ? 'it' : 'them'} and {n === 1 ? 'its' : 'their'} labels. You can undo with Ctrl+Z.</p>,
      confirm: `Delete type and ${n} bin${n === 1 ? '' : 's'}`,
      danger: true,
      onConfirm: doIt,
    });
  }

  return (
    <Modal title="Bin sizes" onClose={onClose} wide footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <p className="hint">
        Use the <b>outside</b> size, including rims and lips. Width = across the front opening, depth = front to back. Fractions are fine (<code>14 3/4</code>).
        <b> Stack overlap</b>: how far each bin sinks into the one below when stacked (0 if they sit fully on top).
        <b> Owned</b>: optional. Fill it in and the app tells you how many more to buy.
      </p>
      <div className="table-scroll">
        <table className="edit-table">
          <thead>
            <tr><th></th><th>Code</th><th>Name</th><th>Width</th><th>Depth</th><th>Height</th><th>Stack overlap</th><th>Owned</th><th>Colour</th><th>In plan</th><th></th></tr>
          </thead>
          <tbody>
            {layout.binTypes.map((t) => (
              <tr key={t.id}>
                <td><MiniBin color={t.color} w={t.w} h={t.h} /></td>
                <td><input className="w-code" value={t.code} onChange={(e) => set(t.id, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }, 'code', 'code')} aria-label="Code" /></td>
                <td><input value={t.name} onChange={(e) => set(t.id, { name: e.target.value }, 'name', 'name')} aria-label="Name" /></td>
                <td><InchField value={t.w} onCommit={(w) => set(t.id, { w }, `${t.code} width`)} width={84} /></td>
                <td><InchField value={t.d} onCommit={(d) => set(t.id, { d }, `${t.code} depth`)} width={84} /></td>
                {/* height and overlap are checked against each other on commit (overlap < height) */}
                <td><InchField value={t.h} onCommit={(h) => set(t.id, { h }, `${t.code} height`)} width={84} /></td>
                <td><InchField value={t.overlap} allowZero onCommit={(overlap) => set(t.id, { overlap }, `${t.code} stack overlap`)} width={84} /></td>
                <td><InchField value={t.owned} integer allowZero allowEmpty suffix="" placeholder="—" onEmpty={() => set(t.id, { owned: null }, 'owned')} onCommit={(owned) => set(t.id, { owned }, 'owned')} width={58} /></td>
                <td><input type="color" value={t.color} onChange={(e) => set(t.id, { color: e.target.value }, 'colour')} aria-label="Colour" /></td>
                <td className="num">{counts.get(t.id)?.total ?? 0}</td>
                <td><button className="btn-icon btn-danger-icon" onClick={() => remove(t)} title={`Delete ${t.code}`} aria-label={`Delete ${t.code}`}><Trash2 size={16} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn" onClick={() => api.commit(addBinType(layout))}><Plus size={15} /> Add bin type</button>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Rack setup
// ---------------------------------------------------------------------------

/** How many stacks and items are on a unit. */
const things = (u: Layout['units'][number]) => u.shelves.reduce((n, s) => n + s.columns.length, 0);

export function RackModal({ api, onClose, confirm }: { api: Api; onClose: () => void; confirm: (c: ConfirmSpec) => void }) {
  const { layout } = api;
  const [bulk, setBulk] = useState({ w: 70, d: 22, h: 17, topH: 24 });
  const form = useFormValidity();

  function bulkApply(kind: 'tiers' | 'tops') {
    const draft = structuredClone(layout);
    for (const u of draft.units)
      for (const s of u.shelves) {
        if (kind === 'tiers' && !s.open) Object.assign(s, { w: bulk.w, d: bulk.d, h: bulk.h });
        if (kind === 'tops' && s.open) Object.assign(s, { w: bulk.w, d: bulk.d, h: bulk.topH });
      }
    api.commitChecked(touch(draft), kind === 'tiers' ? 'every tier size' : 'every open top');
  }

  return (
    <Modal title="Rack setup" onClose={onClose} wide footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <p className="hint">Shelves are listed top → bottom. <b>Clear height</b> = from the shelf surface to the underside of the shelf above (for an open top, as high as you're willing to stack). Only the top shelf of a unit can be an open top.</p>
      <fieldset className="bulk">
        <legend>Set every shelf at once</legend>
        <InchField label="Width" value={bulk.w} onCommit={(w) => setBulk({ ...bulk, w })} onValidity={form.field('w')} width={88} />
        <InchField label="Depth" value={bulk.d} onCommit={(d) => setBulk({ ...bulk, d })} onValidity={form.field('d')} width={88} />
        <InchField label="Tier clear height" value={bulk.h} onCommit={(h) => setBulk({ ...bulk, h })} onValidity={form.field('h')} width={88} />
        <button className="btn" disabled={form.invalid} onClick={() => bulkApply('tiers')}>Apply to all tiers</button>
        <InchField label="Open-top height" value={bulk.topH} onCommit={(topH) => setBulk({ ...bulk, topH })} onValidity={form.field('topH')} width={88} />
        <button className="btn" disabled={form.invalid} onClick={() => bulkApply('tops')}>Apply to all open tops</button>
      </fieldset>
      <div className="units-grid">
        {layout.units.map((u) => (
          <section className="unit-card" key={u.id}>
            <header>
              <input className="unit-name" value={u.name} onChange={(e) => api.commit(updateUnit(layout, u.id, { name: e.target.value }), `${u.id}:name`)} aria-label="Unit name" />
              <button className="btn-icon btn-danger-icon" title="Remove unit" aria-label={`Remove ${u.name}`}
                onClick={() => {
                  const n = things(u);
                  if (!n) return api.commit(removeUnit(layout, u.id));
                  confirm({ title: `Remove ${u.name}?`, body: <p>The {n} thing{n === 1 ? '' : 's'} on it will move to the holding area.</p>, confirm: 'Remove unit', danger: true, onConfirm: () => api.commit(removeUnit(layout, u.id)) });
                }}><Trash2 size={16} /></button>
            </header>
            <table className="edit-table compact">
              <thead><tr><th>Name</th><th>Code</th><th>W</th><th>D</th><th>Clear H</th><th title="Open top: nothing above it. Only the top shelf of a unit can be open.">Open</th><th></th></tr></thead>
              <tbody>
                {u.shelves.map((s, i) => (
                  <tr key={s.id}>
                    <td><input value={s.name} onChange={(e) => api.commit(updateShelf(layout, s.id, { name: e.target.value }), `${s.id}:name`)} aria-label="Shelf name" /></td>
                    <td><input className="w-code" value={s.code} onChange={(e) => api.commit(updateShelf(layout, s.id, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }), `${s.id}:code`)} aria-label="Shelf code" /></td>
                    <td><InchField value={s.w} suffix="" onCommit={(w) => api.commitChecked(updateShelf(layout, s.id, { w }), 'shelf width')} width={62} /></td>
                    <td><InchField value={s.d} suffix="" onCommit={(d) => api.commitChecked(updateShelf(layout, s.id, { d }), 'shelf depth')} width={62} /></td>
                    <td><InchField value={s.h} suffix="" onCommit={(h) => api.commitChecked(updateShelf(layout, s.id, { h }), 'shelf height')} width={62} /></td>
                    <td>{i === 0 && <input type="checkbox" checked={s.open} onChange={(e) => api.commit(updateShelf(layout, s.id, { open: e.target.checked }))} aria-label="Open top" />}</td>
                    <td className="nowrap">
                      <button className="btn-icon" disabled={i === 0} onClick={() => api.commit(moveShelf(layout, s.id, -1))} aria-label="Move up"><ArrowUp size={15} /></button>
                      <button className="btn-icon" disabled={i === u.shelves.length - 1} onClick={() => api.commit(moveShelf(layout, s.id, 1))} aria-label="Move down"><ArrowDown size={15} /></button>
                      <button className="btn-icon btn-danger-icon" aria-label="Remove shelf"
                        onClick={() => {
                          if (!s.columns.length) return api.commit(removeShelf(layout, s.id));
                          confirm({ title: `Remove ${s.name}?`, body: <p>The {s.columns.length} thing{s.columns.length === 1 ? '' : 's'} on it will move to the holding area.</p>, confirm: 'Remove shelf', danger: true, onConfirm: () => api.commit(removeShelf(layout, s.id)) });
                        }}><X size={15} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn" onClick={() => api.commit(addShelf(layout, u.id))}><Plus size={15} /> Shelf at bottom</button>
          </section>
        ))}
      </div>
      <button className="btn" onClick={() => api.commit(addUnit(layout))}><Plus size={15} /> Add unit <span className="muted">(copies the last unit’s shelves)</span></button>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const CODE_STYLES: Array<{ value: CodeStyle; label: string; hint: ReactNode }> = [
  {
    value: 'id+position',
    label: 'ID + position',
    hint: <>Every bin and item also shows a permanent ID (<code>B-042</code>, <code>I-003</code>) that stays with it wherever it moves. Write it on the bin.</>,
  },
  {
    value: 'position',
    label: 'Position only',
    hint: <>Only the location code (<code>U2-T1-C3-L2</code>), which changes when things move. IDs are kept, just not shown.</>,
  },
];

export function SettingsModal({ api, onClose }: { api: Api; onClose: () => void }) {
  const s = api.layout.settings;
  const set = (patch: Partial<Settings>, what: string) => api.commitChecked(touch({ ...structuredClone(api.layout), settings: { ...s, ...patch } }), what);
  return (
    <Modal title="Placement rules" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="settings-grid">
        <InchField label="Gap between neighbours" value={s.gap} allowZero onCommit={(gap) => set({ gap }, 'gap')} />
        <p className="hint">Side-to-side space kept between stacks and items so you can grab them. 0 = neighbours can touch.</p>
        <InchField label="Headroom above stacks" value={s.headroom} allowZero onCommit={(headroom) => set({ headroom }, 'headroom')} />
        <p className="hint">Space kept free above the tallest stack, so you can lift the top bin out. 0 = stacks can reach the shelf above. Above 0, a dashed line on each shelf shows the limit; it must be less than your shortest shelf.</p>
        <InchField label="Drag snapping" value={s.snap} onCommit={(snap) => set({ snap }, 'snap')} />
        <p className="hint">Positions snap to this step while dragging. Things also snap to a neighbour's edge when within 1". Dropped on a spot that is taken, a thing pushes its neighbours aside if the shelf has room for them all.</p>
      </div>
      <h4>Labels &amp; codes</h4>
      <div className="choices" role="radiogroup" aria-label="Labels and codes">
        {CODE_STYLES.map((c) => (
          <label key={c.value} className={'choice' + (s.codes === c.value ? ' on' : '')}>
            <input type="radio" name="codes" checked={s.codes === c.value} onChange={() => api.commit(touch({ ...structuredClone(api.layout), settings: { ...s, codes: c.value } }))} />
            <span><b>{c.label}</b><span className="hint">{c.hint}</span></span>
          </label>
        ))}
      </div>
      <h4>Fixed rules</h4>
      <ul className="hint">
        <li>Everything sits flush with the front of the shelf. Nothing goes behind anything else.</li>
        <li>Bins only stack on identical bins (same type).</li>
        <li>Custom items sit directly on a shelf. Nothing stacks on them.</li>
        <li>Nothing can be deeper than the shelf, or hang off its sides.</li>
      </ul>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Custom item
// ---------------------------------------------------------------------------

const PRESETS: Array<{ label: string; w: number; d: number; h: number }> = [
  { label: 'Laptop (closed)', w: 14, d: 10, h: 1 },
  { label: 'Monitor (boxed)', w: 26, d: 7, h: 17 },
  { label: 'Backpack', w: 12, d: 8, h: 18 },
  { label: 'Storage box', w: 16, d: 12, h: 10 },
];

/**
 * A custom item's label, size and colour. Two uses:
 *  - adding one to the layout (and, with the box ticked, saving it to Custom to place again);
 *  - `edit`: changing an entry of the Custom library. That changes what is placed from now on,
 *    never the items already in a layout.
 */
export function ItemModal({ api, shelfId, shelfName, edit, onClose }: {
  api: Api;
  shelfId: string | null;
  shelfName: string | null;
  edit?: LibraryEntry;
  onClose: () => void;
}) {
  const [item, setItem] = useState<CustomItem>(() => newItem(edit ? { label: edit.label, w: edit.w, d: edit.d, h: edit.h, color: edit.color } : { label: '' }));
  const [save, setSave] = useState(true);
  // The ref is always current, even for a size committed (on blur) by the very click that submits.
  const itemRef = useRef(item);
  const set = (p: Partial<CustomItem>) => {
    itemRef.current = { ...itemRef.current, ...p };
    setItem(itemRef.current);
  };
  const form = useFormValidity();
  /** The item as typed, or null (having said why) while a size cannot be read. */
  function ready(): CustomItem | null {
    // Commit a size that is still being typed, then refuse while any size is unreadable:
    // otherwise the item would be added with the previous (stale) dimensions.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (form.check()) {
      api.toast('Fix the size marked in red first.', 'error');
      return null;
    }
    return { ...itemRef.current, label: itemRef.current.label.trim() || 'Custom item' };
  }
  function create(target: string | null) {
    const it = ready();
    if (!it) return;
    const r = addItem(api.layout, it, target);
    if (!r.ok) return api.toast(r.reason ?? 'Does not fit.', 'error');
    const saved = save && api.custom.add(it);
    const where = target ? `Added "${it.label}"` : `"${it.label}" is in the holding area`;
    api.run(r, `${where}${saved ? ' and saved it to Custom' : ''}.${target ? '' : ' Drag it onto a shelf.'}`);
    onClose();
  }
  function saveEdit() {
    const it = ready();
    if (!it || !edit) return;
    if (!api.custom.update(edit.id, it)) return api.toast('Another saved item is exactly like that.', 'error');
    api.toast(`Saved "${it.label}".`);
    onClose();
  }
  return (
    <Modal
      title={edit ? 'Edit saved item' : 'Add a custom item'}
      onClose={onClose}
      footer={
        edit ? (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={form.invalid} onClick={saveEdit}>Save</button>
          </>
        ) : (
          <>
            <button className="btn" disabled={form.invalid} onClick={() => create(null)}>Add to holding area</button>
            {shelfId && <button className="btn btn-primary" disabled={form.invalid} onClick={() => create(shelfId)}>Add to {shelfName}</button>}
          </>
        )
      }
    >
      {edit ? (
        <p className="hint">This changes the saved item: the ones you place from now on. Items already on your shelves stay as they are.</p>
      ) : (
        <p className="hint">For things that aren't in bins: laptops, monitors, bags, boxes. Measure them the way they'll sit on the shelf: <b>width</b> across the front, <b>depth</b> front to back.</p>
      )}
      <TextField label="Label" value={item.label} onChange={(label) => set({ label })} placeholder="e.g. Dell 27in monitor" />
      <div className="dims">
        <InchField label="Width" value={item.w} onCommit={(w) => set({ w })} onValidity={form.field('w')} />
        <InchField label="Depth" value={item.d} onCommit={(d) => set({ d })} onValidity={form.field('d')} />
        <InchField label="Height" value={item.h} onCommit={(h) => set({ h })} onValidity={form.field('h')} />
      </div>
      {!edit && (
        <>
          <div className="presets">
            <span className="muted small">Rough starting points (measure yours):</span>
            {PRESETS.map((p) => (
              <button key={p.label} className="btn btn-sm btn-ghost preset" onClick={() => set({ ...p, label: item.label || p.label })}>{p.label} {p.w}×{p.d}×{p.h}</button>
            ))}
          </div>
          <TextField label="Contents / description" value={item.contents} onChange={(contents) => set({ contents })} multiline rows={2} />
        </>
      )}
      <div className="field">
        <span className="field-label">Colour</span>
        <Swatches value={item.color} onChange={(color) => set({ color: color ?? '#475569' })} />
      </div>
      {!edit && (
        <label className="switch" title="Keeps its label, size and colour under Custom in the left rail, in every layout. Each one you place from there is its own item.">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <span>Save to Custom <span className="muted">to place it again with a click, in any layout</span></span>
        </label>
      )}
      {!edit && !shelfId && <p className="hint">Tip: click a shelf first to add straight onto it.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export function ExportModal({ api, onClose, onPrint, onImport, problems }: {
  api: Api;
  onClose: () => void;
  onPrint: (scope: VisualScope) => void;
  /** `library` is what the file carries of saved custom items (empty for most files): it is merged into Custom either way. */
  onImport: (layout: Layout, mode: 'replace' | 'new', library: LibraryEntry[]) => void;
  problems: Problem[];
}) {
  const { layout } = api;
  const [tab, setTab] = useState<'visual' | 'text' | 'backup'>('visual');
  const [scopeKey, setScopeKey] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [pending, setPending] = useState<{ layout: Layout; library: LibraryEntry[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const library = api.custom.entries;
  /** How many of the file's saved items are not in Custom yet. */
  const fresh = pending ? mergeLibrary(library, pending.library).added : 0;
  const text = useMemo(() => (tab === 'text' ? exportText(layout) : ''), [tab, layout]);
  const base = `${slug(layout.name)}-${stamp()}`;
  const [skipped, setSkipped] = useState(readSkipped);
  const scope: VisualScope = scopeKey === 'all' ? { unitIds: 'all', holding: true } : { unitIds: [scopeKey], holding: false };
  const scopeName = scopeKey === 'all' ? 'all' : slug(layout.units.find((u) => u.id === scopeKey)?.name ?? 'unit');
  const errors = problems.filter((p) => p.level === 'error').length;

  async function png() {
    setBusy(true);
    try {
      const { svgToPng } = await import('../render/exporters');
      download(`${base}-${scopeName}.png`, await svgToPng(layout, scope));
    } catch (e) {
      api.toast(e instanceof Error ? e.message : 'PNG export failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function readFile(f: File) {
    setImportErr(null);
    setPending(null);
    if (f.size > 5_000_000) return setImportErr('That file is too large to be a ShelfVis layout.');
    try {
      const file = await f.text();
      setPending({ layout: parseLayout(file), library: libraryFromFile(file) });
    } catch (e) {
      setImportErr(e instanceof ImportError ? e.message : 'Could not read that file.');
    }
  }

  return (
    <Modal title="Export & import" onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {(['visual', 'text', 'backup'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'visual' ? 'Picture / print' : t === 'text' ? 'Text & spreadsheet' : 'Backup & import'}
          </button>
        ))}
      </div>
      {errors > 0 && tab !== 'backup' && (
        <p className="warn-box">
          Heads up: this layout has {errors} problem{errors === 1 ? '' : 's'}. {tab === 'visual' ? 'The things that do not fit are outlined in red in the picture and on the printed sheets.' : 'They are listed at the end of the text export.'}
        </p>
      )}

      {tab === 'visual' && (
        <div className="export-pane">
          <label className="field">
            <span className="field-label">What to include</span>
            <select value={scopeKey} onChange={(e) => setScopeKey(e.target.value)}>
              <option value="all">All units + holding area</option>
              {layout.units.map((u) => <option key={u.id} value={u.id}>{u.name} only</option>)}
            </select>
          </label>
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy} onClick={png}>{busy ? 'Rendering…' : 'Download PNG image'}</button>
            <button className="btn" onClick={async () => {
              const { buildSVG } = await import('../render/exporters');
              download(`${base}-${scopeName}.svg`, buildSVG(layout, scope, 10).svg, 'image/svg+xml');
            }}>Download SVG (scalable)</button>
            <button className="btn" onClick={() => onPrint(scope)}>Print / save as PDF</button>
          </div>
          <p className="hint">Print gives one page per unit: the drawing plus a list of every bin and its contents. Tape a copy to each unit. In the print dialog, choose "Save as PDF" to get a file.</p>
        </div>
      )}

      {tab === 'text' && (
        <div className="export-pane">
          <textarea className="mono export-text" readOnly value={text} aria-label="Text export" />
          <div className="btn-row">
            <button className="btn btn-primary" onClick={async () => {
              try { await navigator.clipboard.writeText(text); api.toast('Copied to clipboard.'); } catch { api.toast('Copy failed. Select the text and copy it manually.', 'error'); }
            }}>Copy text</button>
            <button className="btn" onClick={() => download(`${base}.txt`, text)}>Download .txt</button>
            <button className="btn" onClick={() => download(`${base}.csv`, exportCSV(layout), 'text/csv;charset=utf-8')}>Download CSV (Excel / Sheets)</button>
          </div>
          <p className="hint">
            Location codes read <code>U2-T1-C3-L2</code>: Unit 2, shelf T1, 3rd column from the left, 2nd bin from the bottom.
            {showsIds(layout) && <> IDs such as <code>B-042</code> never change, so a bin keeps its ID when it moves.</>}
          </p>
        </div>
      )}

      {tab === 'backup' && (
        <div className="export-pane">
          <h4>Backup</h4>
          <p className="hint">
            Your layouts are saved in <b>this browser only</b>. Download a backup to move them to another computer or browser, or before clearing browser data.
            The file holds this layout{library.length > 0 && <> and your {plural(library.length, 'saved custom item')}</>}.
          </p>
          <button className="btn btn-primary" onClick={() => download(`${base}.shelfvis.json`, exportJSON(layout, library), 'application/json')}>Download backup (.json)</button>
          <h4>Import</h4>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          {importErr && <p className="err-box">{importErr}</p>}
          {pending && (
            <div className="import-ok">
              <p>Ready to import <b>{pending.layout.name}</b>: {plural(pending.layout.units.length, 'unit')}, {plural(pending.layout.binTypes.length, 'bin type')}, last changed {new Date(pending.layout.updatedAt).toLocaleString()}.</p>
              {pending.library.length > 0 && (
                <p className="import-library">
                  The file also has {plural(pending.library.length, 'saved custom item')}: {fresh === 0 ? 'all of them are in Custom already.' : `${fresh === pending.library.length ? '' : `${fresh} of them `}will be added to Custom.`}
                </p>
              )}
              <div className="btn-row">
                <button className="btn btn-primary" onClick={() => { onImport(pending.layout, 'new', pending.library); onClose(); }}>Import as a new layout</button>
                <button className="btn btn-danger" onClick={() => { onImport(pending.layout, 'replace', pending.library); onClose(); }}>Replace "{layoutName(layout)}"</button>
              </div>
            </div>
          )}
          {skipped.length > 0 && (
            <>
              <h4>Skipped data</h4>
              <p className="hint">
                {skipped.length === 1 ? 'A saved layout' : `${skipped.length} saved layouts`} could not be read and {skipped.length === 1 ? 'was' : 'were'} set aside instead of being deleted:{' '}
                {skipped.map((s) => `"${s.name}" (${s.reason.replace(/\.$/, '')})`).join(', ')}.
              </p>
              <div className="btn-row">
                <button className="btn" onClick={() => download('shelfvis-skipped-layouts.json', JSON.stringify(skipped, null, 2), 'application/json')}>Download skipped data</button>
                <button className="btn btn-danger" onClick={() => { clearSkipped(); setSkipped([]); }}>Delete it from this browser</button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

export function LayoutsModal({ layouts, activeId, onSwitch, onAdd, onDelete, onRename, onClose, confirm }: {
  layouts: Layout[];
  activeId: string;
  onSwitch: (id: string) => void;
  onAdd: (l: Layout) => void;
  onDelete: (id: string) => void;
  onRename: (name: string) => void;
  onClose: () => void;
  confirm: (c: ConfirmSpec) => void;
}) {
  const active = layouts.find((l) => l.id === activeId)!;
  return (
    <Modal title="Layouts" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <p className="hint">Keep several versions to try ideas: duplicate the current one, experiment, switch back. All are saved in this browser. A new blank layout starts with one unit.</p>
      <TextField label="Name of current layout" value={active.name} onChange={onRename} placeholder="Untitled layout" />
      <ul className="layout-list">
        {layouts.map((l) => {
          const bins = [...countBins(l).values()].reduce((a, n) => a + n.total, 0);
          return (
            <li key={l.id} className={l.id === activeId ? 'on' : ''}>
              <button className="linkish" onClick={() => onSwitch(l.id)} disabled={l.id === activeId}>
                <b>{layoutName(l)}</b>
              </button>
              <span className="muted small"> · {plural(l.units.length, 'unit')} · {plural(bins, 'bin')} · {new Date(l.updatedAt).toLocaleString()}</span>
              <button className="btn-icon btn-danger-icon" aria-label={`Delete ${layoutName(l)}`} title="Delete"
                onClick={() => confirm({ title: `Delete "${layoutName(l)}"?`, body: <p>This can't be undone. Download a backup first if you might want it back.</p>, confirm: 'Delete layout', danger: true, onConfirm: () => onDelete(l.id) })}><Trash2 size={16} /></button>
            </li>
          );
        })}
      </ul>
      <div className="btn-row">
        <button className="btn" onClick={() => onAdd({ ...structuredClone(active), id: uid('l-'), name: `${layoutName(active)} (copy)`, updatedAt: new Date().toISOString() })}>Duplicate current</button>
        <button className="btn" onClick={() => onAdd(defaultLayout(`Layout ${layouts.length + 1}`))}>New blank layout</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------

export function HelpModal({ onClose }: { onClose: () => void }) {
  const keys: Array<[string, string]> = [
    ['Drag', 'Move a bin. Drop on the room map to send it to another shelf'],
    ['Shift + drag', 'Move a whole stack'],
    ['Double-click', 'Edit a bin’s label'],
    ['↑ / ↓', 'Previous / next shelf'],
    ['[ / ]', 'Same shelf on the previous / next unit'],
    ['V', 'Show / hide the depth strip'],
    ['+ / − / 0', 'Zoom in / out / fit'],
    ['Drag empty space', 'Move around a zoomed shelf (or drag the frame in the small overview)'],
    ['← / →', `Nudge the selection by the snap step (Shift = 1")`],
    ['Delete', 'Delete what’s selected'],
    ['Ctrl/⌘ + D', 'Duplicate'],
    ['Ctrl/⌘ + Z / Shift + Z', 'Undo / redo (and go to the shelf that changed)'],
    ['/ or Ctrl/⌘ + K', 'Search'],
    ['Esc', 'Cancel a drag / clear selection'],
  ];
  return (
    <Modal title="How ShelfVis works" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Got it</button>}>
      <ol className="help-steps">
        <li><b>Measure first.</b> Open <i>Setup → Bin sizes</i> and <i>Rack & shelves</i> and enter real outside dimensions. The checks are only as good as those numbers. A new layout has one shelving unit; add the rest of yours in <i>Rack & shelves</i>.</li>
        <li><b>Pick a shelf</b> on the room map (left). You work on one shelf at a time.</li>
        <li><b>Add bins</b> from <i>Add</i> in the left rail: click a size to add it to this shelf (it goes on a matching stack while one has room), or drag it where you want it. Green means it fits. Red means it doesn't, and the reason is shown. Drop a bin on a matching stack to stack it; drop it on anything else and the neighbours slide aside to make room.</li>
        <li><b>Things that aren't in bins</b> (a monitor, a bag): <i>Custom → New item</i>, with your own measurements. Saved ones stay under <i>Custom</i> in every layout: click or drag one to place another. Each one placed is its own item.</li>
        <li><b>Label them.</b> Double-click a bin to name it and list what's inside. Search finds it later.</li>
        <li><b>Export.</b> Print a sheet per unit, or copy a text list.</li>
      </ol>
      <table className="keys">
        <tbody>{keys.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody>
      </table>
      <p className="hint">Sizes are in inches. Everything is saved automatically in this browser. Use Export → Backup to keep a copy (of this layout and your saved custom items).</p>
      <p className="hint">The drawing is to scale, so what you see matches the real proportions.</p>
    </Modal>
  );
}
