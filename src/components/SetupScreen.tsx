import { ArrowLeft, ArrowRight, Check, Minus, Plus, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { readImportFile, summarize, type ImportFile } from '../model/backup';
import { DEFAULT_LAYOUT_NAME, layoutName } from '../model/defaults';
import { ImportError } from '../model/migrate';
import { blankBinType } from '../model/ops';
import { BIN_PRESETS, presetBinTypes, SHELVING_PRESETS, type BinPresetSet, type ShelvingPreset } from '../model/presets';
import { fmt } from '../model/rules';
import {
  binProblems, blankDraft, buildRoom, freeName, SETUP_LIMITS, shelvingProblems, tierHeights, withPerTier, withTiers, type RoomDraft, type ShelvingField,
} from '../model/setup';
import type { BinType, Layout } from '../model/types';
import { useLatest } from '../state/useLatest';
import { BackupContents } from './BackupContents';
import { BinTypeTable } from './BinTypeTable';
import { InchField, TextField, useFormValidity } from './ui';

type BinChoice = BinPresetSet['id'] | 'none';
const STEPS = ['Shelving', 'Bins', 'Your data'] as const;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The setup: three short steps that describe the room (shelving, bins) and say where the data
 * lives, and end in a layout.
 *
 *  - `first`: a first visit. It is the whole page and cannot be put aside: the ways out are to
 *    finish it, to restore a backup instead, or the developer's shortcut.
 *  - `again`: asked for later, from the Setup menu. It can be closed, and what it makes is a new
 *    layout beside the ones that exist.
 */
export function SetupScreen(p: {
  mode: 'first' | 'again';
  /** The layouts that exist, so the new one gets a name of its own. Empty on a first visit. */
  layouts: Layout[];
  /** The layout that is open now (`again` only). */
  current?: Layout;
  onFinish: (layout: Layout) => void;
  /** The developer's shortcut: skip the questions and load the room this app was first made for. */
  onDevSkip: () => void;
  /** A backup file (or a single layout) to start from instead (`first` only). */
  onRestore?: (file: ImportFile) => void;
  onClose?: () => void;
}) {
  const first = p.mode === 'first';
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(blankDraft);
  // Always current, even for a size committed (on blur) by the very click that moves on.
  const draftRef = useRef(draft);
  const set = (to: RoomDraft) => {
    draftRef.current = to;
    setDraft(to);
  };
  /** The shelving size picked: a preset's id, 'custom', or nothing yet. */
  const [size, setSize] = useState<string | null>(null);
  const [choice, setChoice] = useState<BinChoice | null>(null);
  /** The bin sizes of each starting point, as edited: going back to one finds it as it was left. */
  const [tables, setTables] = useState<Partial<Record<BinChoice, BinType[]>>>({});
  const tablesRef = useRef(tables);
  const [name, setName] = useState(() => freeName(DEFAULT_LAYOUT_NAME, p.layouts));
  /** Steps on which Next was pressed with something missing: from then on, what is missing is marked. */
  const [tried, setTried] = useState<boolean[]>([false, false]);
  const [restore, setRestore] = useState<ImportFile | null>(null);
  const [restoreErr, setRestoreErr] = useState<string | null>(null);
  /** Agreed to restore a backup without the layouts that cannot be read. */
  const [anyway, setAnyway] = useState(false);
  const form = useFormValidity();
  const root = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const widthRef = useRef<HTMLDivElement>(null);

  const errors = shelvingProblems(draft);
  /** A complaint is shown at once for a value that is there, and for a missing one only after Next. */
  const err = (field: ShelvingField, value: number | null): string | undefined => (tried[0] || value !== null ? errors[field] : undefined);
  const types = choice ? (tables[choice] ?? []) : [];
  const rowProblems = binProblems(types);

  // Esc closes it, where it can be closed. A field that used Esc to undo its own edit has handled it already.
  const close = useLatest(p.onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  // Opened over the app: focus comes in, and goes back to what opened it.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  function go(to: number) {
    setStep(to);
    setRestore(null);
    root.current?.scrollTo({ top: 0 });
  }
  /** Mark what is missing on this step and put the cursor in the first of it. */
  function stay(at: number) {
    setTried((t) => t.map((v, i) => v || i === at));
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }
  function next() {
    // Commit a size that is still being typed, so it is judged as typed.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (step === 0) {
      if (form.check() || Object.keys(shelvingProblems(draftRef.current)).length) return stay(0);
      return go(1);
    }
    const list = choice ? (tablesRef.current[choice] ?? []) : [];
    if (!choice || form.check() || binProblems(list).size) return stay(1);
    go(2);
  }
  function finish() {
    const list = choice ? (tablesRef.current[choice] ?? []) : [];
    p.onFinish(buildRoom(name, draftRef.current, list));
  }

  function pickSize(preset: ShelvingPreset) {
    setSize(preset.id);
    set({ ...draftRef.current, w: preset.w, d: preset.d });
  }
  /** A width or depth typed by hand: the size is no longer the preset's, unless it still matches it. */
  function typeSize(patch: Partial<Pick<RoomDraft, 'w' | 'd'>>) {
    const nextDraft = { ...draftRef.current, ...patch };
    const preset = SHELVING_PRESETS.find((s) => s.id === size);
    if (!preset || preset.w !== nextDraft.w || preset.d !== nextDraft.d) setSize('custom');
    set(nextDraft);
  }

  function putTable(of: BinChoice, list: BinType[]) {
    tablesRef.current = { ...tablesRef.current, [of]: list };
    setTables(tablesRef.current);
  }
  function choose(c: BinChoice) {
    setChoice(c);
    if (!tablesRef.current[c]) putTable(c, c === 'none' ? [] : presetBinTypes(c));
  }

  async function readFile(f: File) {
    setRestoreErr(null);
    setAnyway(false);
    if (f.size > 20_000_000) return setRestoreErr('That file is too large to be a ShelfVis backup.');
    try {
      setRestore(readImportFile(await f.text()));
      root.current?.scrollTo({ top: 0 });
    } catch (e) {
      setRestoreErr(e instanceof ImportError ? e.message : 'Could not read that file.');
    }
  }

  const title = first ? 'Set up your storage room' : 'Set up a new layout';
  const heights = tierHeights(draft);
  const blocked = restore?.kind === 'backup' && restore.backup.invalid.length > 0 && !anyway;

  return (
    <div className={'setup' + (first ? '' : ' setup-again')} ref={root} tabIndex={-1} role={first ? 'main' : 'dialog'} aria-modal={first ? undefined : true} aria-label={title}>
      <div className="setup-page">
        <header className="setup-head">
          <div className="brand">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            <span>ShelfVis</span>
          </div>
          {p.onClose && <button className="btn-icon" onClick={p.onClose} aria-label="Close setup" title="Close (Esc)"><X size={18} /></button>}
        </header>

        {restore ? (
          <>
            <div className="setup-intro">
              <h1>Restore from a backup</h1>
              <p className="muted">This puts back what the file holds, instead of setting up from scratch.</p>
            </div>
            <section className="setup-card setup-restore" aria-label="Restore from a backup">
              {restore.kind === 'backup' ? (
                <>
                  <BackupContents backup={restore.backup} />
                  {restore.backup.invalid.length > 0 && (
                    <label className="switch">
                      <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
                      <span>Restore the other {plural(restore.backup.layouts.length, 'layout')} without {restore.backup.invalid.length === 1 ? 'it' : 'them'}</span>
                    </label>
                  )}
                </>
              ) : (
                <SingleLayout layout={restore.layout} library={restore.library.length} />
              )}
            </section>
            <footer className="setup-foot">
              <button className="btn" onClick={() => setRestore(null)}><ArrowLeft size={15} /> Back to setup</button>
              <span className="setup-foot-gap" />
              <button className="btn btn-primary" disabled={blocked} onClick={() => p.onRestore?.(restore)}>
                <Check size={16} /> {restore.kind === 'backup' ? 'Restore this backup' : 'Restore this layout'}
              </button>
            </footer>
          </>
        ) : (
          <>
            <div className="setup-intro">
              <h1>{title}</h1>
              <p className="muted">
                {first ? 'Three short steps: your shelving, your bins, and where your data lives.' : 'The same three steps as the first time. What you set up here becomes a new layout.'}
              </p>
              <ol className="setup-steps" aria-label="Steps">
                {STEPS.map((s, i) => (
                  <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
                    <span className="setup-step-no">{i < step ? <Check size={13} /> : i + 1}</span>
                    {s}
                  </li>
                ))}
              </ol>
            </div>

            {step === 0 && (
              <section className="setup-card setup-shelving" aria-label="Shelving">
                <div className="setup-form">
                  <div className="setup-q">
                    <h2>How many shelving units?</h2>
                    <div className="setup-fields setup-inline">
                      <Stepper label="Shelving units" bare value={draft.units} min={1} max={SETUP_LIMITS.units} onChange={(units) => set({ ...draftRef.current, units })} />
                      <p className="hint">They all start out the same. Make one different later in Setup → Rack &amp; shelves.</p>
                    </div>
                  </div>

                  <div className="setup-q">
                    <h2>How big is a shelf?</h2>
                    <div className="size-presets">
                      {(['wire', 'garage'] as const).map((kind) => (
                        <div className="size-row" key={kind}>
                          <span className="size-kind">{kind === 'wire' ? 'Wire shelving' : 'Steel garage shelving'}</span>
                          {SHELVING_PRESETS.filter((s) => s.kind === kind).map((s) => (
                            <button key={s.id} type="button" className={'chip-choice' + (size === s.id ? ' on' : '')} aria-pressed={size === s.id} aria-label={s.name} title={s.name} onClick={() => pickSize(s)}>
                              {s.w} × {s.d}
                            </button>
                          ))}
                        </div>
                      ))}
                      <div className="size-row">
                        <span className="size-kind">Anything else</span>
                        <button type="button" className={'chip-choice' + (size === 'custom' ? ' on' : '')} aria-pressed={size === 'custom'}
                          onClick={() => {
                            setSize('custom');
                            widthRef.current?.querySelector('input')?.focus();
                          }}>
                          Custom
                        </button>
                      </div>
                    </div>
                    <div className="setup-fields" ref={widthRef}>
                      <InchField label="Shelf width" value={draft.w} allowEmpty onEmpty={() => typeSize({ w: null })} onCommit={(w) => typeSize({ w })} onValidity={form.field('w')} error={err('w', draft.w)} width={116} />
                      <InchField label="Shelf depth" value={draft.d} allowEmpty onEmpty={() => typeSize({ d: null })} onCommit={(d) => typeSize({ d })} onValidity={form.field('d')} error={err('d', draft.d)} width={116} />
                    </div>
                    <p className="hint">Inches: width across the front, depth front to back. The sizes above are the nominal ones on the box, so measure the space you can really use.</p>
                  </div>

                  <div className="setup-q">
                    <h2>Tiers</h2>
                    <div className="setup-fields">
                      <Stepper label="Tiers per unit" value={draft.tiers} min={1} max={SETUP_LIMITS.tiers} onChange={(tiers) => set(withTiers(draftRef.current, tiers))} />
                      {!draft.perTier && (
                        <InchField label="Clear height between tiers" value={draft.clearH} allowEmpty onEmpty={() => set({ ...draftRef.current, clearH: null })}
                          onCommit={(clearH) => set({ ...draftRef.current, clearH })} onValidity={form.field('clearH')} error={err('clearH', draft.clearH)} width={116} />
                      )}
                    </div>
                    <p className="hint">A tier is a shelf with another shelf above it. Measure from the top of one shelf to the underside of the one above: no maker publishes it, so there is no default.</p>
                    <label className="switch">
                      <input type="checkbox" checked={draft.perTier} onChange={(e) => set(withPerTier(draftRef.current, e.target.checked))} />
                      <span>Tiers have different spacing</span>
                    </label>
                    {draft.perTier && (
                      <div className="setup-fields tier-fields">
                        {heights.map((_, n) => heights.length - n).map((tier) => (
                          <InchField key={tier} label={`Tier ${tier}${tier === heights.length && tier > 1 ? ' (highest)' : tier === 1 && heights.length > 1 ? ' (lowest)' : ''}`}
                            value={heights[tier - 1]} allowEmpty
                            onEmpty={() => set({ ...draftRef.current, tierH: draftRef.current.tierH.map((h, i) => (i === tier - 1 ? null : h)) })}
                            onCommit={(v) => set({ ...draftRef.current, tierH: draftRef.current.tierH.map((h, i) => (i === tier - 1 ? v : h)) })}
                            onValidity={form.field(`tier${tier}`)} error={err(`tier${tier}`, heights[tier - 1])} width={116} />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="setup-q">
                    <h2>The top of the unit</h2>
                    <div className="setup-fields">
                      <div className="field">
                        <span className="field-label">Do you keep things on top?</span>
                        <div className="seg-radio" role="radiogroup" aria-label="Open top">
                          <label className={draft.openTop ? 'on' : ''}>
                            <input type="radio" name="open-top" checked={draft.openTop} onChange={() => set({ ...draftRef.current, openTop: true })} />
                            Yes, an open top
                          </label>
                          <label className={draft.openTop ? '' : 'on'}>
                            <input type="radio" name="open-top" checked={!draft.openTop} onChange={() => set({ ...draftRef.current, openTop: false })} />
                            No
                          </label>
                        </div>
                      </div>
                      {draft.openTop && (
                        <InchField label="Max stack height on top" value={draft.topH} allowEmpty onEmpty={() => set({ ...draftRef.current, topH: null })}
                          onCommit={(topH) => set({ ...draftRef.current, topH })} onValidity={form.field('topH')} error={err('topH', draft.topH)} width={116} />
                      )}
                    </div>
                    {draft.openTop && <p className="hint">An open top has nothing above it. Say how high you are willing to stack there: up to the ceiling, or as far as you can reach.</p>}
                  </div>
                </div>
                <aside className="setup-preview" aria-label="Preview">
                  <UnitSketch draft={draft} />
                  <p className="setup-preview-cap">{draft.units === 1 ? 'One unit' : `${draft.units} units like this one`}</p>
                </aside>
              </section>
            )}

            {step === 1 && (
              <section className="setup-card setup-bins" aria-label="Bins">
                <div className="setup-q">
                  <h2>Which bins do you use?</h2>
                  <div className="bin-choices" role="radiogroup" aria-label="Bin sizes to start from">
                    {BIN_PRESETS.map((s) => (
                      <label key={s.id} className={'choice' + (choice === s.id ? ' on' : '')}>
                        <input type="radio" name="bins" checked={choice === s.id} onChange={() => choose(s.id)} />
                        <span><b>{s.label}</b><span className="hint">{s.bins.length} sizes. {s.about}</span></span>
                      </label>
                    ))}
                    <label className={'choice' + (choice === 'none' ? ' on' : '')}>
                      <input type="radio" name="bins" checked={choice === 'none'} onChange={() => choose('none')} />
                      <span><b>I’ll add my own</b><span className="hint">Start with an empty list.</span></span>
                    </label>
                  </div>
                  {!choice && <p className={tried[1] ? 'field-err setup-need' : 'hint'}>{tried[1] ? 'Choose one of the three to go on.' : 'Pick a starting point. You can change every size before you go on, and at any time afterwards.'}</p>}
                </div>
                {choice && (
                  <div className="setup-q">
                    <h2>{choice === 'none' ? 'Your bin sizes' : `${BIN_PRESETS.find((s) => s.id === choice)!.label} sizes`}</h2>
                    {types.length > 0 ? (
                      <BinTypeTable
                        types={types}
                        problems={rowProblems}
                        onValidity={form.field}
                        onChange={(t, patch) => putTable(choice, (tablesRef.current[choice] ?? []).map((x) => (x.id === t.id ? { ...x, ...patch } : x)))}
                        onRemove={(t) => putTable(choice, (tablesRef.current[choice] ?? []).filter((x) => x.id !== t.id))}
                      />
                    ) : (
                      <p className="setup-empty">No sizes yet. Add them here, or later in Setup → Bin sizes.</p>
                    )}
                    <button className="btn setup-add" onClick={() => putTable(choice, [...(tablesRef.current[choice] ?? []), blankBinType(tablesRef.current[choice] ?? [])])}>
                      <Plus size={15} /> Add a size
                    </button>
                    <p className="hint">
                      Outside sizes in inches: width across the front opening, depth front to back.
                      {choice !== 'none' && <> These are the maker’s published outside dimensions; measure your own bins where a fit is tight.</>}
                      {' '}Stack overlap, how many you own and colours are in Setup → Bin sizes.
                    </p>
                  </div>
                )}
              </section>
            )}

            {step === 2 && (
              <section className="setup-card setup-data" aria-label="Your data">
                <div className="setup-q">
                  <h2>Where your data lives</h2>
                  <ul className="data-notes">
                    <li><b>In this browser only.</b> Nothing is sent anywhere, and there is no account.</li>
                    <li><b>Clearing this site’s browser data deletes it.</b></li>
                    <li><b>Safari can delete it</b> if you do not open ShelfVis for 7 days.</li>
                    <li><b>So download a backup now and then</b> (Export → Backup &amp; import). ShelfVis reminds you when the last one is more than a week old.</li>
                  </ul>
                </div>
                <div className="setup-q setup-summary">
                  <h2>{first ? 'Your room' : 'The new layout'}</h2>
                  <TextField label="Name" value={name} onChange={setName} placeholder={DEFAULT_LAYOUT_NAME} />
                  <ul className="summary-list">
                    <li>{plural(draft.units, 'unit')}, {fmt(draft.w ?? 0)} × {fmt(draft.d ?? 0)}″</li>
                    <li>
                      {plural(draft.tiers, 'tier')}{' '}
                      ({new Set(heights).size === 1 ? `${fmt(heights[0] ?? 0)}″ clear` : `${heights.map((h) => fmt(h ?? 0)).reverse().join(', ')}″ clear, highest first`})
                      {draft.openTop ? `, under an open top (up to ${fmt(draft.topH ?? 0)}″)` : ', nothing on top'}
                    </li>
                    <li>{types.length === 0 ? 'No bin sizes yet' : `${plural(types.length, 'bin size')}: ${types.map((t) => t.code).join(', ')}`}</li>
                  </ul>
                  {p.current && <p className="hint">This adds a new layout and opens it. “{layoutName(p.current)}” stays as it is.</p>}
                  <p className="hint">Next, click a size under <b>Add</b> to put a bin on the shelf. The <b>?</b> button in the top bar explains the rest.</p>
                </div>
              </section>
            )}

            <footer className="setup-foot">
              {step > 0 && <button className="btn" onClick={() => go(step - 1)}><ArrowLeft size={15} /> Back</button>}
              {step === 0 && p.onRestore && (
                <>
                  <button className="linkish setup-restore-link" onClick={() => fileRef.current?.click()}><Upload size={14} /> Have a backup file? Restore it</button>
                  <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label="Backup file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void readFile(f);
                    }} />
                  {restoreErr && <span className="field-err" role="alert">{restoreErr}</span>}
                </>
              )}
              <span className="setup-foot-gap" />
              {tried[step] && (step === 0 ? Object.keys(errors).length > 0 : !!choice && rowProblems.size > 0) && <span className="field-err">Fill in what is marked in red.</span>}
              {step < 2 ? (
                <button className="btn btn-primary" onClick={next}>Next <ArrowRight size={15} /></button>
              ) : (
                <button className="btn btn-primary" onClick={finish}><Check size={16} /> {first ? 'Create my room' : 'Create the layout'}</button>
              )}
            </footer>
          </>
        )}
      </div>
      <button className="dev-skip" onClick={p.onDevSkip} title="Skip the setup: 4 units of 70 × 22 (open top 24, three tiers of 17) and the ReadySpace bin sizes">dev: load defaults</button>
    </div>
  );
}

/** A whole number with − and + beside it. It always holds a number within its limits. */
function Stepper(p: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; /** The label is said by a heading above: it is not written again. */ bare?: boolean }) {
  const [text, setText] = useState(String(p.value));
  // oxlint-disable-next-line react/set-state-in-effect -- the field keeps its own text while typing; a new value from outside replaces it
  useEffect(() => setText(String(p.value)), [p.value]);
  const clamp = (n: number) => Math.max(p.min, Math.min(p.max, n));
  function commit() {
    const n = /^\d+$/.test(text.trim()) ? clamp(Number(text.trim())) : p.value;
    setText(String(n));
    if (n !== p.value) p.onChange(n);
  }
  return (
    <div className="field">
      {!p.bare && <span className="field-label">{p.label}</span>}
      <span className="stepper">
        <button type="button" className="btn-icon" disabled={p.value <= p.min} onClick={() => p.onChange(clamp(p.value - 1))} aria-label={`One fewer: ${p.label}`}><Minus size={15} /></button>
        <input value={text} inputMode="numeric" aria-label={p.label} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              p.onChange(clamp(p.value + (e.key === 'ArrowUp' ? 1 : -1)));
            }
          }} />
        <button type="button" className="btn-icon" disabled={p.value >= p.max} onClick={() => p.onChange(clamp(p.value + 1))} aria-label={`One more: ${p.label}`}><Plus size={15} /></button>
      </span>
    </div>
  );
}

/** What a single-layout file holds, for someone restoring from one on a first visit. */
function SingleLayout({ layout, library }: { layout: Layout; library: number }) {
  const s = summarize(layout);
  return (
    <div className="backup-contents">
      <p className="backup-contents-head"><b>One layout</b> (not a full backup)</p>
      <ul className="backup-layouts">
        <li>
          <b>{s.name}</b>
          <span className="muted">{plural(s.units, 'unit')} · {plural(s.bins, 'bin')} · {plural(s.items, 'item')} · changed {new Date(s.updatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
        </li>
      </ul>
      <p className="backup-extras">Saved custom items: <b>{library}</b></p>
    </div>
  );
}

/** A measurement as the sketch writes it; "?" until it has been typed in. */
const said = (v: number | null) => (v === null ? '?' : `${fmt(v)}″`);

/**
 * One unit from the front, to scale, as described so far: tiers with their clear heights, the
 * open top if there is one. A measurement not typed yet is drawn at a stand-in size and marked "?".
 */
function UnitSketch({ draft }: { draft: RoomDraft }) {
  const W = 300;
  const H = 360;
  const BOARD = 4;
  const STAND_IN = 15;
  const w = draft.w ?? 48;
  const heights = tierHeights(draft);
  const top = draft.openTop ? (draft.topH ?? STAND_IN) : 0;
  const tall = heights.reduce<number>((n, h) => n + (h ?? STAND_IN), 0) + top;
  const boards = (heights.length + 1) * BOARD;
  const scale = Math.min((W - 56) / w, (H - 44 - boards) / (tall + 3));
  const uw = w * scale;
  const x = (W - uw) / 2;
  const floor = H - 26;
  // Bottom shelf first, then up: each tier is the gap above its shelf.
  let y = floor - 3 * scale;
  const parts: React.ReactNode[] = [];
  heights.forEach((h, i) => {
    const gap = (h ?? STAND_IN) * scale;
    parts.push(<rect key={`b${i}`} className="sketch-board" x={x} y={y - BOARD} width={uw} height={BOARD} rx={1} />);
    y -= BOARD;
    parts.push(<rect key={`g${i}`} className="sketch-gap" x={x} y={y - gap} width={uw} height={gap} />);
    if (gap >= 15)
      parts.push(
        <text key={`t${i}`} className={'sketch-label' + (h === null ? ' unknown' : '')} x={W / 2} y={y - gap / 2} textAnchor="middle" dominantBaseline="central">
          Tier {i + 1} · {said(h)}
        </text>,
      );
    y -= gap;
  });
  parts.push(<rect key="roof" className="sketch-board" x={x} y={y - BOARD} width={uw} height={BOARD} rx={1} />);
  y -= BOARD;
  const postTop = y;
  if (draft.openTop) {
    const gap = top * scale;
    parts.push(<rect key="top" className="sketch-top" x={x + 1} y={y - gap} width={uw - 2} height={gap} rx={2} />);
    if (gap >= 15)
      parts.push(
        <text key="topt" className={'sketch-label' + (draft.topH === null ? ' unknown' : '')} x={W / 2} y={y - gap / 2} textAnchor="middle" dominantBaseline="central">
          Top · up to {said(draft.topH)}
        </text>,
      );
  }
  return (
    <svg className="unit-sketch" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img"
      aria-label={`One unit: ${heights.length} ${heights.length === 1 ? 'tier' : 'tiers'}${draft.openTop ? ' under an open top' : ''}`}>
      {parts}
      <rect className="sketch-post" x={x - 4} y={postTop} width={4} height={floor - postTop} rx={1} />
      <rect className="sketch-post" x={x + uw} y={postTop} width={4} height={floor - postTop} rx={1} />
      <line className="sketch-floor" x1={12} x2={W - 12} y1={floor + 0.5} y2={floor + 0.5} />
      <text className={'sketch-label' + (draft.w === null || draft.d === null ? ' unknown' : '')} x={W / 2} y={H - 8} textAnchor="middle">
        {said(draft.w)} wide × {said(draft.d)} deep
      </text>
    </svg>
  );
}
