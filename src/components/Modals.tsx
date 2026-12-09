import { fromUnits, getUnits, len, lenText, snapSteps, unitSymbol, unitWord } from '../model/units';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { ParsedBackup } from '../model/backup';
import { addBlank, binTypes, codeProblem, copyToMine, freeColor, lidChoice, lidChoices, setColor, setLid, setOwned, updateMine, usedTypes, type FileBinType, type MyBin } from '../model/bins';
import { CATALOG, LID_GROUPS, LINE_NAMES } from '../model/catalog';
import { layoutName, uid } from '../model/defaults';
import { exportCSV, exportText } from '../model/io';
import type { LibraryEntry } from '../model/library';
import { setLink } from '../model/links';
import { addItem, addShelf, addUnit, moveShelf, newItem, removeShelf, removeUnit, touch, updateShelf, updateUnit } from '../model/ops';
import { countBins, showsIds, type Problem } from '../model/rules';
import { binProblems, binRowNote, catalogCodeNote, emptyCopy, freeName, isNewSize } from '../model/setup';
import type { CodeStyle, CustomItem, Layout, Settings, StackingRule } from '../model/types';
import { download, slug, stamp, type VisualScope } from '../render/download';
import type { BackupStatus } from '../state/useBackupState';
import { BackupPane } from './BackupPane';
import { BinTypeTable, cleanCode, type BinRow } from './BinTypeTable';
import type { Api } from './Inspector';
import { LengthField, MiniBin, Modal, Swatches, TextField, useFormValidity, Affiliation } from './ui';

// ---------------------------------------------------------------------------
// Confirm
// ---------------------------------------------------------------------------

export interface ConfirmSpec {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  /** Nothing is being asked: the dialog only says something, and has one button to close it. */
  notice?: boolean;
  /** The main button is there but cannot be pressed (the body says why). */
  confirmDisabled?: boolean;
  /** A second way to go on, between Cancel and the main button. */
  alt?: { label: string; run: () => void };
  onConfirm: () => void;
}

export function ConfirmModal({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  return (
    <Modal
      title={spec.title}
      onClose={onClose}
      footer={
        <>
          {!spec.notice && <button className="btn" onClick={onClose}>Cancel</button>}
          {spec.alt && <button className="btn" onClick={() => { onClose(); spec.alt!.run(); }}>{spec.alt.label}</button>}
          <button className={spec.danger ? 'btn btn-danger' : 'btn btn-primary'} disabled={spec.confirmDisabled} onClick={() => { onClose(); spec.onConfirm(); }}>{spec.confirm}</button>
        </>
      }
    >
      {spec.body}
    </Modal>
  );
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
// Bins
// ---------------------------------------------------------------------------

/**
 * Setup → Bins: every bin size there is, and how many of each are owned. The owner's own sizes
 * ("Custom bins") can be added, changed and deleted; the catalog lines are shown as they are.
 * Nothing here belongs to one layout: a change is a change in all of them.
 *
 * `focus` is the id of a size to start on: the one whose card under CUSTOM asked to be changed.
 * `layouts` are all the layouts as they are stored: "In plan" is this layout's count, and its
 * hover says how many each of the others has (they are alternative plans for one room, often,
 * so the numbers are not added up).
 */
export function BinsModal({ api, layouts, focus, onClose }: { api: Api; layouts: ReadonlyArray<Layout>; focus?: string | null; onClose: () => void }) {
  const { layout, bins } = api;
  const reg = bins.registry;
  const counts = countBins(layout);
  const others = useMemo(() => layouts.filter((l) => l.id !== layout.id).map((l) => ({ name: layoutName(l), used: usedTypes(l) })), [layouts, layout.id]);
  const inPlan = others.length
    ? (id: string) => [`In this layout: ${counts.get(id)?.total ?? 0}`, ...others.map((o) => `${o.name}: ${o.used.get(id) ?? 0}`)].join(' · ')
    : undefined;
  const types = binTypes(reg);
  const rows = (group: string): BinRow[] => types.filter((t) => t.group === group);
  const notes = new Map(reg.mine.flatMap((m) => {
    const note = catalogCodeNote(m.code);
    return note ? [[m.id, note] as const] : [];
  }));

  // Only as it opens: the row may be gone, or the cursor elsewhere, by the time anything else changes.
  // (This runs after the dialog's own first focus, and within the click that opened it.)
  const startOn = useRef(focus);
  useEffect(() => {
    if (startOn.current) focusRow(startOn.current);
  }, []);

  function change(t: BinRow, patch: Partial<Omit<MyBin, 'id'>>, what: string) {
    const next = updateMine(reg, t.id, patch);
    // A new width, depth, height or overlap can stop things from fitting, and a top that is no longer flat can no longer carry what stands on it; a code, a name or a colour cannot.
    if ('w' in patch || 'd' in patch || 'h' in patch || 'overlap' in patch || 'flatTop' in patch) bins.resize(next, what);
    else bins.set(next);
  }
  function add() {
    const { registry, bin } = addBlank(reg);
    // drawn at once, so the cursor goes into the new row within this click
    flushSync(() => bins.set(registry));
    focusRow(bin.id);
  }
  function copy(t: BinRow) {
    const made = copyToMine(reg, t.id);
    if (!made) return;
    flushSync(() => bins.set(made.registry));
    api.toast(`Copied ${t.code} to Custom bins${made.bin.code === t.code ? '' : ` as ${made.bin.code}`}. Correct its sizes there.`);
    focusRow(made.bin.id);
  }

  return (
    <Modal title="Bins" onClose={onClose} wide footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <p className="hint">
        Every size here is in every layout: the built-in lines under <b>Add</b>, your own under <b>Custom</b>. <b>Owned</b> is optional: how many you have in all. Fill it in and each layout tells you when its plan needs more.
      </p>
      <section className="bin-group" aria-label="Custom bins">
        <h4>Custom bins <span className="muted">sizes of your own, shared by all your layouts</span></h4>
        {reg.mine.length > 0 ? (
          <BinTypeTable types={rows('mine')} counts={counts} inPlan={inPlan} notes={notes} checkCode={(t, code) => codeProblem(reg.mine, t.id, code)}
            onChange={change} onOwned={(t, owned) => bins.set(setOwned(reg, t.id, owned))} onColor={(t, color) => bins.set(setColor(reg, t.id, color))}
            onRemove={(t) => bins.remove(t.id)}
            lids={{ choices: (t) => lidChoices(reg, t.id), value: (t) => lidChoice(reg, t.id), onSet: (t, value) => bins.resize(setLid(reg, t.id, value), `what ${t.code} stacks with`) }} />
        ) : (
          <p className="setup-empty">Add a bin here only if it is not in the lists below.</p>
        )}
        <button className="btn add-bin" onClick={add}><Plus size={15} /> Add a bin</button>
        <p className="hint">
          Use the <b>outside</b> size, including rims and lips. Width = across the front opening, depth = front to back. {getUnits() === 'cm' ? <>Sizes are in centimetres; millimetres work too (<code>375 mm</code>).</> : <>Fractions are fine (<code>14 3/4</code>).</>}
          <b> Stack overlap</b>: how far each bin sinks into the one below when stacked (0 if they sit fully on top).
          <b> Flat top</b>: tick it for a bin with a lid, so that things no wider and no deeper than it can be put on it; without it, only bins of the same size go on it.
          <b> Stacks with</b>: another size that takes the same lid, so the two can be in one stack. It counts only in a layout whose <b>Placement rules</b> allow stacking boxes that share a lid.
          Changing a size changes it in every layout that uses it.
        </p>
      </section>
      {CATALOG.map((line) => (
        <section className="bin-group" key={line.id} aria-label={line.label}>
          <h4>{line.label} <span className="muted">built in: {line.bins.length} sizes, as the maker publishes them</span></h4>
          <BinTypeTable types={rows(line.id)} counts={counts} inPlan={inPlan} fixed
            onOwned={(t, owned) => bins.set(setOwned(reg, t.id, owned))} onColor={(t, color) => bins.set(setColor(reg, t.id, color))} onCopy={copy} lids={line.bins.some((b) => b.lid) ? { said: sharesLidWith } : undefined} />
        </section>
      ))}
      <p className="hint">Built-in sizes cannot be changed. If your bin measures differently, <b>Copy to Custom bins</b> and correct the copy.</p>
      <Affiliation />
    </Modal>
  );
}

/** For a catalog size: the other sizes its maker says take the same lid ("S22L"), or nothing. */
function sharesLidWith(t: BinRow): string {
  const group = LID_GROUPS.find((g) => g.id === t.lid);
  return group ? group.codes.filter((c) => c !== t.code).join(', ') : '';
}

/**
 * Put the cursor in the code of a row, with the code selected. The row has to be on the page
 * already: this is done at once, never a frame later, when it could land in the middle of
 * whatever is being typed next and replace the selected code with it.
 */
function focusRow(id: string) {
  const code = document.querySelector<HTMLInputElement>(`[data-bin-row="${CSS.escape(id)}"] input`);
  code?.scrollIntoView({ block: 'nearest' });
  code?.focus();
  code?.select();
}

/**
 * A bin size of one's own, typed in whole without leaving the shelf (CUSTOM → New → Bin size):
 * code, width, depth, height and, if wanted, a name. The colour is chosen for it. Everything
 * else about a size (stack overlap, how many are owned, another colour) is in Setup → Bins.
 *
 * The checks are those of the setup's bins step: a code, one that no other of the owner's sizes
 * has, three sizes; and a size the app has already is said to be so, and not added again.
 */
export function BinSizeModal({ api, onClose }: { api: Api; onClose: () => void }) {
  const mine = api.bins.registry.mine;
  const [bin, setBin] = useState({ code: '', name: '', w: 0, d: 0, h: 0, flatTop: false });
  // The ref is always current, even for a size committed (on blur) by the very click that submits.
  const binRef = useRef(bin);
  const set = (p: Partial<typeof bin>) => {
    binRef.current = { ...binRef.current, ...p };
    setBin(binRef.current);
  };
  /** "Add" was pressed with something missing: from then on, what is missing is marked. */
  const [tried, setTried] = useState(false);
  const form = useFormValidity();
  const [color] = useState(() => freeColor(mine));

  const asRow = (b: typeof bin): MyBin => ({ ...b, id: '', overlap: 0, color });
  /** What stops this from being added, if anything: a code that cannot be used, or sizes that are missing. */
  const problemOf = (b: typeof bin) => {
    const row = asRow(b);
    const found = binProblems([row], mine).get('');
    // A code another of the owner's sizes has is worth saying before the sizes are typed, too.
    const code = found?.code ?? (found?.sizes ? codeProblem(mine, '', b.code) : undefined);
    return code || found?.sizes ? { code, sizes: !!found?.sizes } : null;
  };
  const row = asRow(bin);
  const problem = problemOf(bin);
  const note = binRowNote(row, mine);
  /** All typed, and it is a size the app has already: built in, or one of the owner's own. */
  const known = !problem && !isNewSize(row, mine);
  const codeSaid = problem?.code && (tried || bin.code) ? problem.code : undefined;

  function add() {
    // Commit a size that is still being typed, then refuse while any size is unreadable.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (form.check()) return api.toast('Fix the size marked in red first.', 'error');
    const b = binRef.current;
    if (problemOf(b)) return setTried(true);
    if (!isNewSize(asRow(b), mine)) return;
    const made = api.bins.add(b);
    if (!made) return api.toast('That size could not be added. Check its code and try again.', 'error');
    api.toast(`Added ${made.code} to Custom. Click or drag it to place a bin; it is there in every layout.`);
    onClose();
    // Its card is in the rail once this event has been handled: bring it into view.
    requestAnimationFrame(() => document.querySelector(`.rail-custom [data-bin-type="${CSS.escape(made.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  }

  const dim = (k: 'w' | 'd' | 'h', label: string) => (
    <LengthField label={label} value={bin[k] > 0 ? bin[k] : null} allowEmpty onEmpty={() => set({ [k]: 0 })} onCommit={(v) => set({ [k]: v })}
      onValidity={form.field(k)} error={tried && !(bin[k] > 0) ? 'Needed' : undefined} />
  );
  return (
    <Modal
      title="Add a bin size"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={form.invalid || known} onClick={add}>Add to Custom</button>
        </>
      }
    >
      <p className="hint">
        For a bin you have several of that is in no built-in list. Bins of one size stack on each other and are counted, and the size is there in every layout.
        For a one-off thing (a monitor, a bag), use <b>New → Item</b> instead.
      </p>
      <div className="bin-quick">
        <label className={'field' + (codeSaid ? ' has-err' : '')}>
          <span className="field-label">Code</span>
          <input className="w-code" value={bin.code} aria-invalid={!!codeSaid} aria-describedby={codeSaid ? 'bin-quick-code-err' : undefined} placeholder="e.g. TOTE"
            onChange={(e) => set({ code: cleanCode(e.target.value) })} />
        </label>
        <TextField label="Name (optional)" value={bin.name} onChange={(name) => set({ name })} placeholder="e.g. Grey 27 gal tote" />
        {/* under both fields: it is a sentence, and the code's column is narrow */}
        {codeSaid && <span className="field-err bin-quick-err" id="bin-quick-code-err">{codeSaid}</span>}
      </div>
      <div className="dims">
        {dim('w', 'Width')}
        {dim('d', 'Depth')}
        {dim('h', 'Height')}
      </div>
      <label className="switch" data-flat-top="" title="Tick this for a bin with a lid or another flat top. Anything that is no wider and no deeper than the bin can then be put on it. Without it, only bins of this same size go on it.">
        <input type="checkbox" checked={bin.flatTop} onChange={(e) => set({ flatTop: e.target.checked })} />
        <span>Flat top<span className="muted">: things can go on it</span></span>
      </label>
      {note && !codeSaid && <p className="bin-quick-note" role="status">{note}</p>}
      <p className="hint">
        The <b>outside</b> size in {unitWord()}, rims and lips included: width across the front opening, depth front to back. {getUnits() === 'cm' ? <>Millimetres work too (<code>375 mm</code>).</> : <>Fractions are fine (<code>14 3/4</code>).</>}
      </p>
      <p className="hint bin-quick-colour">
        <MiniBin color={color} w={bin.w || 12} h={bin.h || 8} />
        <span>A colour is picked for it. Stack overlap, how many you own and the colour are in <i>Setup → Bins</i>.</span>
      </p>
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
        <LengthField label="Width" value={bulk.w} onCommit={(w) => setBulk({ ...bulk, w })} onValidity={form.field('w')} width={88} />
        <LengthField label="Depth" value={bulk.d} onCommit={(d) => setBulk({ ...bulk, d })} onValidity={form.field('d')} width={88} />
        <LengthField label="Tier clear height" value={bulk.h} onCommit={(h) => setBulk({ ...bulk, h })} onValidity={form.field('h')} width={88} />
        <button className="btn" disabled={form.invalid} onClick={() => bulkApply('tiers')}>Apply to all tiers</button>
        <LengthField label="Open-top height" value={bulk.topH} onCommit={(topH) => setBulk({ ...bulk, topH })} onValidity={form.field('topH')} width={88} />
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
              <thead><tr><th>Name</th><th>Code</th><th>W ({unitSymbol()})</th><th>D ({unitSymbol()})</th><th>Clear H ({unitSymbol()})</th><th title="Open top: nothing above it. Only the top shelf of a unit can be open.">Open</th><th></th></tr></thead>
              <tbody>
                {u.shelves.map((s, i) => (
                  <tr key={s.id}>
                    <td><input value={s.name} onChange={(e) => api.commit(updateShelf(layout, s.id, { name: e.target.value }), `${s.id}:name`)} aria-label="Shelf name" /></td>
                    <td><input className="w-code" value={s.code} onChange={(e) => api.commit(updateShelf(layout, s.id, { code: e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 6) }), `${s.id}:code`)} aria-label="Shelf code" /></td>
                    <td><LengthField value={s.w} suffix="" onCommit={(w) => api.commitChecked(updateShelf(layout, s.id, { w }), 'shelf width')} width={66} /></td>
                    <td><LengthField value={s.d} suffix="" onCommit={(d) => api.commitChecked(updateShelf(layout, s.id, { d }), 'shelf depth')} width={66} /></td>
                    <td><LengthField value={s.h} suffix="" onCommit={(h) => api.commitChecked(updateShelf(layout, s.id, { h }), 'shelf height')} width={66} /></td>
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

const STACKING: Array<{ value: StackingRule; label: string; hint: ReactNode }> = [
  {
    value: 'identical',
    label: 'Stack only identical bins',
    hint: <>A bin goes only on bins of its own size.</>,
  },
  {
    value: 'lid',
    label: 'Also stack boxes that share a lid',
    hint: <>A box may also go on another size that takes the same lid, in any order: where the maker says so in writing (see <b>Stacks with</b> in Setup → Bins), or where you have said so for your own bins. Switching back leaves mixed stacks where they are and marks each as a problem.</>,
  },
];

export function SettingsModal({ api, onClose }: { api: Api; onClose: () => void }) {
  const s = api.layout.settings;
  const set = (patch: Partial<Settings>, what: string) => api.commitChecked(touch({ ...structuredClone(api.layout), settings: { ...s, ...patch } }), what);
  return (
    <Modal title="Placement rules" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="settings-grid">
        <LengthField label="Gap between neighbours" value={s.gap} allowZero onCommit={(gap) => set({ gap }, 'gap')} />
        <p className="hint">Side-to-side space kept between stacks and items so you can grab them. 0 = neighbours can touch.</p>
        <LengthField label="Headroom above stacks" value={s.headroom} allowZero onCommit={(headroom) => set({ headroom }, 'headroom')} />
        <p className="hint">Space kept free above the tallest stack, so you can lift the top bin out. 0 = stacks can reach the shelf above. Above 0, a dashed line on each shelf shows the limit; it must be less than your shortest shelf.</p>
        <div className="snap-field">
          <LengthField label="Drag snapping" value={s.snap} onCommit={(snap) => set({ snap }, 'snap')} />
          <div className="snap-steps" role="group" aria-label="Common steps">
            {snapSteps().map((step) => (
              <button key={step} type="button" className={'chip-choice' + (Math.abs(s.snap - step) < 1e-9 ? ' on' : '')} aria-pressed={Math.abs(s.snap - step) < 1e-9} onClick={() => set({ snap: step }, 'snap')}>
                {len(step)}
              </button>
            ))}
          </div>
        </div>
        <p className="hint">Positions snap to this step while dragging. Things also snap to a neighbour's edge when within {lenText(1)}. Dropped on a spot that is taken, a thing pushes its neighbours aside if the shelf has room for them all.</p>
      </div>
      <h4>Stacking</h4>
      <div className="choices" role="radiogroup" aria-label="Stacking">
        {STACKING.map((c) => (
          <label key={c.value} className={'choice' + (s.stacking === c.value ? ' on' : '')}>
            <input type="radio" name="stacking" checked={s.stacking === c.value} onChange={() => set({ stacking: c.value }, 'the stacking rule')} />
            <span><b>{c.label}</b><span className="hint">{c.hint}</span></span>
          </label>
        ))}
      </div>
      <label className={'choice' + (s.freeStack ? ' on' : '')} data-free-stack="">
        <input type="checkbox" checked={s.freeStack} onChange={(e) => set({ freeStack: e.target.checked }, 'the stacking rule')} />
        <span>
          <b>Smaller things on larger ones</b>
          <span className="hint">
            Anything may stand on a thing with a flat top that is at least as wide and as deep as it is: a small lidded box on a larger one, a box on a custom item, an item on a box.
            A lidded box has a flat top, and so has a custom item unless it says <i>Nothing goes on top of it</i>. An open bin (ReadySpace, AkroBins) has none: only bins of its own size go on it.
            Switching this off leaves such stacks where they are and marks each as a problem.
          </span>
        </span>
      </label>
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
        <li>New things are put down at the front edge of the shelf. Afterwards a thing can be pushed back (<kbd>B</kbd>), pulled to the front (<kbd>F</kbd>) or dragged in the plan, so one thing may stand behind another.</li>
        <li>Two things are in each other's way only if they overlap both from side to side and from front to back. The gap is kept side to side; front to back, things may touch.</li>
        <li>A stack or an item can be turned a quarter (Rotate, or <kbd>R</kbd>): its depth then goes across the front. A whole stack turns together.</li>
        <li>A stack is as wide and as deep as the largest thing in it, and its whole height has to fit under the shelf above. Weight is not looked at.</li>
        <li>Nothing can reach past the back of the shelf, or hang off its sides.</li>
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
 *  - adding one to the layout (and, with the box ticked, saving it to Custom to place again: the
 *    one added is then its first copy);
 *  - `edit`: changing an entry of the Custom library, and with it every copy in every layout.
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
  /** "Copies stack": copies of the saved item go on each other. */
  const [stacks, setStacks] = useState(!!edit?.stacks);
  /** "Nothing goes on top of it": it carries nothing (a lamp, a bag). */
  const [noTop, setNoTop] = useState(!!edit?.noTop);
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
    if (noTop) it.noTop = true;
    const r = addItem(api.layout, it, target);
    if (!r.ok) return api.toast(r.reason ?? 'Does not fit.', 'error');
    // Saved, the one just placed is its first copy (of the one that was saved already, if it is just like one).
    const { label, w, d, h, color } = it;
    const saved = save ? api.custom.add({ label, w, d, h, color, ...(stacks ? { stacks: true } : {}), ...(noTop ? { noTop: true } : {}) }) : null;
    const where = target ? `Added "${it.label}"` : `"${it.label}" is in the holding area`;
    api.run(saved ? { ...r, layout: setLink(r.layout, it.id, saved.entry.id) } : r, `${where}${saved?.added ? ' and saved it to Custom' : ''}.${target ? '' : ' Drag it onto a shelf.'}`);
    onClose();
  }
  function saveEdit() {
    const it = ready();
    if (!it || !edit) return;
    const { label, w, d, h, color } = it;
    // With copies on the shelves, this asks first; the dialog closes once the change is made.
    api.saved.change(edit, { label, w, d, h, color, ...(stacks ? { stacks: true } : {}), ...(noTop ? { noTop: true } : {}) }, onClose);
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
        <p className="hint">This changes the saved item, and every copy of it on your shelves, in every layout. If there are copies, you are shown how many and where before anything changes.</p>
      ) : (
        <p className="hint">For things that aren't in bins: laptops, monitors, bags, boxes. Measure them the way they'll sit on the shelf: <b>width</b> across the front, <b>depth</b> front to back.</p>
      )}
      <TextField label="Label" value={item.label} onChange={(label) => set({ label })} placeholder="e.g. Dell 27in monitor" />
      <div className="dims">
        <LengthField label="Width" value={item.w} onCommit={(w) => set({ w })} onValidity={form.field('w')} />
        <LengthField label="Depth" value={item.d} onCommit={(d) => set({ d })} onValidity={form.field('d')} />
        <LengthField label="Height" value={item.h} onCommit={(h) => set({ h })} onValidity={form.field('h')} />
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
        <label className="switch" title="Keeps its label, size and colour under Custom in the left rail, in every layout. Each one you place from there is a copy with its own ID, contents and notes, and follows the saved item.">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <span>Save to Custom <span className="muted">to place it again with a click, in any layout</span></span>
        </label>
      )}
      {(edit || save) && (
        <label className="switch" title="Copies of this saved item can be put on top of each other, like identical bins: click or drop a copy on a stack of them. Off, a copy goes on another only as any smaller thing goes on a larger one.">
          <input type="checkbox" checked={stacks} onChange={(e) => setStacks(e.target.checked)} />
          <span>Copies stack<span className="muted">: copies of this item can go on top of each other</span></span>
        </label>
      )}
      <label className="switch" data-no-top="" title="Tick this for something that cannot carry anything: a lamp, a plant, a bag. Otherwise things that are no wider and no deeper than it can be put on it.">
        <input type="checkbox" checked={noTop} onChange={(e) => setNoTop(e.target.checked)} />
        <span>Nothing goes on top of it</span>
      </label>
      {!edit && !shelfId && <p className="hint">Tip: click a shelf first to add straight onto it.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export function ExportModal({ api, onClose, onPrint, onImport, onImportBackup, onFullBackup, backup, layoutCount, problems }: {
  api: Api;
  onClose: () => void;
  onPrint: (scope: VisualScope) => void;
  /**
   * `types` are the bin sizes the file carries (they join Custom bins, or are recognised as catalog sizes);
   * `library` is what it carries of saved custom items (empty for most files): it is merged into Custom either way.
   */
  onImport: (layout: Layout, types: FileBinType[], mode: 'replace' | 'new', library: LibraryEntry[]) => void;
  /** A full backup: replace everything with it, or add its layouts and saved items to what is here. */
  onImportBackup: (backup: ParsedBackup, mode: 'replace' | 'add') => void;
  /** Download everything as one file. */
  onFullBackup: () => void;
  backup: BackupStatus;
  layoutCount: number;
  problems: Problem[];
}) {
  const { layout } = api;
  const [tab, setTab] = useState<'visual' | 'text' | 'backup'>('visual');
  const [scopeKey, setScopeKey] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const text = useMemo(() => (tab === 'text' ? exportText(layout) : ''), [tab, layout]);
  const base = `${slug(layout.name)}-${stamp()}`;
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
        <BackupPane api={api} layoutCount={layoutCount} status={backup} onFullBackup={onFullBackup} onImportLayout={onImport} onImportBackup={onImportBackup} onClose={onClose} />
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
      <p className="hint">Keep several versions to try ideas: duplicate the current one, experiment, switch back. All are saved in this browser. A new layout has the same shelves as this one, with nothing on them. Bin sizes and how many you own are the same in every layout.</p>
      <TextField label="Name of current layout" value={active.name} onChange={onRename} placeholder="Untitled layout" />
      <ul className="layout-list">
        {layouts.map((l) => {
          const bins = [...usedTypes(l).values()].reduce((a, n) => a + n, 0);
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
        <button className="btn" title="The same units, shelves and rules as this layout, with nothing placed"
          onClick={() => onAdd(emptyCopy(active, freeName(`Layout ${layouts.length + 1}`, layouts)))}>New layout (same shelves)</button>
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
    ['Enter', 'Name what’s selected (with a whole stack selected, its top bin or item)'],
    ['Double-click', 'Edit a bin’s label'],
    ['↑ / ↓', 'Previous / next shelf'],
    ['[ / ]', 'Same shelf on the previous / next unit'],
    ['R', 'Rotate what’s selected a quarter (a whole stack turns together)'],
    ['B / F', 'Push what’s selected to the back of the shelf / pull it to the front'],
    ['Alt + ↑ / ↓', `Move the selection towards the back / the front by the snap step (Shift = ${lenText(fromUnits(1))})`],
    ['V', 'Show / hide the plan (the shelf from above)'],
    ['+ / − / 0', 'Zoom in / out / fit'],
    ['Drag empty space', 'Move around a zoomed shelf (or drag the frame in the small overview)'],
    ['← / →', `Nudge the selection by the snap step (Shift = ${lenText(fromUnits(1))})`],
    ['Delete', 'Delete what’s selected'],
    ['Ctrl/⌘ + D', 'Duplicate'],
    ['Ctrl/⌘ + Z / Shift + Z', 'Undo / redo (and go to the shelf that changed)'],
    ['/ or Ctrl/⌘ + K', 'Search your bins and items'],
    ['A', 'Find a size to add (the box over Add and Custom)'],
    ['Esc', 'Cancel a drag / clear selection'],
  ];
  return (
    <Modal title="How ShelfVis works" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Got it</button>}>
      <ol className="help-steps">
        <li><b>Measure first.</b> The setup asked for your shelving; change it in <i>Setup → Rack & shelves</i>, with real outside dimensions. The checks are only as good as those numbers. <i>Setup → Run setup again</i> starts another layout from scratch.</li>
        <li><b>Bin sizes are built in.</b> The {LINE_NAMES} sizes are always there, in every layout. <i>Setup → Bins</i> is where you say how many of each size you own: one count per size, which every layout’s plan is checked against. If a built-in bin measures differently, <i>Copy to Custom bins</i> there and correct the copy.</li>
        <li><b>Pick a shelf</b> on the room map (left). You work on one shelf at a time.</li>
        <li><b>Add bins</b> from <i>Add</i> in the left rail: click a size to add it to this shelf (it goes on a matching stack while one has room), or drag it where you want it. The list at the top of <i>Add</i> picks which built-in lines are shown ({LINE_NAMES}); unticking one hides its cards, never the bins on your shelves. A line’s heading folds its cards away. The box at the top (<kbd>A</kbd>) finds a size under <i>Add</i> and <i>Custom</i> by code, name or size. Green means it fits. Red means it doesn't, and the reason is shown. Drop a bin on the top of a stack that can carry it to stack it: the pointer at or above the middle of the top bin. Drop it lower, or on anything else, and it goes on the floor beside it while the neighbours slide aside to make room (only those that stand in the same row front to back); the label that follows the pointer says when aiming higher would stack it.</li>
        <li><b>Turn things.</b> <i>Rotate</i> (or <kbd>R</kbd>) turns the selected stack or item a quarter, so its depth is across the front; it then carries a round-arrow badge at its top corner. A new bin or item that is too deep for the shelf, but fits turned, is put down turned, and a message says so. Open-fronted bins can be turned too: the opening then faces the side.</li>
        <li><b>Front to back.</b> A new thing is put down at the front edge. Select it and <i>Push to back</i> (<kbd>B</kbd>) slides it to the back of the shelf, or up against whatever stands behind it; <i>Pull to front</i> (<kbd>F</kbd>) brings it back; <kbd>Alt</kbd>+<kbd>↑</kbd> and <kbd>Alt</kbd>+<kbd>↓</kbd> move it a step. Where it cannot go any further, a message says what is in the way. Something else can then stand in front of it. <i>Plan</i> (<kbd>V</kbd>) shows the shelf from above, to scale, the back at the top: drag things in it to put them anywhere front to back. In the plan nothing slides aside: a thing goes where you drop it (snapped to the edges and to its neighbours), or the drop is refused with the reason. The plan opens by itself the first time you move something back. In the front view, what stands behind something is drawn pale, a dashed outline shows where it is hidden, and where its top is in plain view a line on it, starting with ↑, says how far back it stands. A drop goes to what you see under the pointer: on the part of a taller stack that shows above the thing in front of it, it goes on that stack. A thing that stands back with nothing in front of it has its distance written on the board under it. Two things are in each other's way only where they overlap both from side to side and from front to back; the gap is kept only side to side. The <i>free</i> figure counts only width that is clear from front to back. Lining a shelf up (the four buttons in its header) works row by row, and never moves one thing past another in its row.</li>
        <li><b>Stacks.</b> A bin goes on bins of its own size. With <i>Smaller things on larger ones</i> on (it is, unless you switch it off in <i>Setup → Placement rules</i>), anything also goes on a flat top that is at least as wide and as deep as it is: drop it there. Lidded boxes have a flat top, and so have custom items unless they say <i>Nothing goes on top of it</i>; open bins (ReadySpace, AkroBins) carry only bins of their own size. One bin can say <i>Nothing goes on top of it</i> too (in the inspector): then nothing goes on it, not even another of its size. Ticked while something stands on it, you are asked whether to move that to Holding. A thing that fits a top only when turned is turned as it lands, and a message says so. <i>Placement rules</i> can also allow boxes that share a lid to stack in any order.</li>
        <li><b>Anything of your own</b> is under <i>Custom</i>, in every layout, and is clicked or dragged like the cards under <i>Add</i>. <i>Custom → New → Bin size</i> is for a bin that is in no built-in list: its bins stack on each other and are counted, like the built-in ones. The pencil on its card opens <i>Setup → Bins</i>, where a size is changed. <i>Custom → New → Item</i> is for a thing that isn't a bin (a monitor, a bag). Each one placed from <i>Custom</i> is a copy with its own ID, contents and notes; its name, size and colour are the saved item’s, so changing the saved item changes every copy (you are asked first), and changing a copy asks whether all of them change or only that one. Copies of one saved item go on each other where its <i>Copies stack</i> is on, whatever their size.</li>
        <li><b>Label them.</b> A new bin is selected, and the keys work on it at once (<kbd>B</kbd> pushes it back): press <kbd>Enter</kbd> to name it, or double-click any bin, then list what's inside. Search finds it later.</li>
        <li><b>Export.</b> Print a sheet per unit, or copy a text list.</li>
      </ol>
      <table className="keys">
        <tbody>{keys.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody>
      </table>
      <p className="hint">Sizes are shown and typed in {unitWord()}; the <b>in | cm</b> switch in the top bar changes that for the whole app, and changes nothing that is stored. In either unit a size can be typed with its own: <code>375 mm</code>, <code>37.5 cm</code>, <code>14 3/4 in</code>.</p>
      <p className="hint">Everything is saved automatically, in this browser only: clearing its data deletes it, and Safari can after 7 days without a visit. <i>Export → Backup &amp; import → Download full backup</i> saves every layout, your bins, your saved custom items and your preferences in one file, and the same place puts them back. You are reminded when the last backup is over a week old.</p>
      <p className="hint">Layouts from before bin sizes were built in: their ReadySpace sizes are now the built-in ones (L, MW, MT, M, S and XS got the maker’s numbers), and any other size they had is under Custom. No bin was moved or deleted; what no longer fits is listed under Problems.</p>
      <p className="hint">The drawing is to scale, so what you see matches the real proportions.</p>
      <Affiliation />
    </Modal>
  );
}
