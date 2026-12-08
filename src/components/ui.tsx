import { X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AFFILIATION } from '../model/catalog';
import { PALETTE } from '../model/defaults';
import { fmt, fromUnits, len, readLength, setUnits, unitSymbol } from '../model/units';
import { useLatest } from '../state/useLatest';
import { useUnits } from '../state/useUnits';

/** Open modals, bottom → top. Only the top one reacts to Esc and Tab. */
const modalStack: HTMLDivElement[] = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal(p: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useLatest(p.onClose);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalStack.push(box);
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== box) return;
      if (e.key === 'Escape') {
        // A field that used Esc to undo its own edit has already handled it.
        if (e.defaultPrevented) return;
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      // Keep Tab inside the dialog.
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const at = document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) {
        e.preventDefault();
        box.focus();
      } else if (!box.contains(at) || at === box) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey ? at === first : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    // Bubble phase, so fields inside the dialog see the key first.
    window.addEventListener('keydown', onKey);
    const first = box.querySelector<HTMLElement>('input, textarea, select, button:not(.modal-x)');
    (first ?? box).focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = modalStack.indexOf(box);
      if (i >= 0) modalStack.splice(i, 1);
      // Give focus back to whatever opened the dialog. With another dialog still
      // open underneath, focus must land inside that one.
      const under = modalStack.at(-1);
      const back = opener && opener !== document.body && opener.isConnected && (!under || under.contains(opener)) ? opener : under;
      back?.focus();
    };
  }, [close]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className={'modal' + (p.wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={p.title} ref={ref} tabIndex={-1}>
        <header className="modal-head">
          <h2>{p.title}</h2>
          <button className="btn-icon modal-x" onClick={p.onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="modal-body">{p.children}</div>
        {p.footer && <footer className="modal-foot">{p.footer}</footer>}
      </div>
    </div>
  );
}

/**
 * A field for a length. The value is in inches, as everything stored is; the field shows and
 * reads it in the unit in force (see units.ts for what can be typed: fractions, "37.5", "375 mm",
 * "14 3/4 in"). With `integer` it is a plain whole number instead (a count).
 * Commits on blur / Enter; shows the problem inline when invalid.
 * Esc puts the last good value back.
 */
export function LengthField(p: {
  label?: string;
  /** What the field is, read out, where the label is elsewhere (a column heading). */
  name?: string;
  value: number | null;
  onCommit: (v: number) => void;
  /** Told whenever the text becomes readable / unreadable, so a form can refuse to submit. */
  onValidity?: (ok: boolean) => void;
  allowZero?: boolean;
  allowEmpty?: boolean;
  onEmpty?: () => void;
  width?: number;
  title?: string;
  integer?: boolean;
  suffix?: string;
  placeholder?: string;
  /** Something wrong with the value that only the form can know (it is required, or too large). Shown like the field's own complaints. */
  error?: string;
}) {
  const id = useId();
  const units = useUnits();
  /** The value as the field writes it. A count is not a length: it is never converted. */
  const show = (v: number | null) => (v === null ? '' : p.integer ? String(v) : fmt(v, units));
  const showRef = useLatest(show);
  const shown = show(p.value);
  const [text, setText] = useState(shown);
  const [err, setErr] = useState<string | null>(null);
  const valueRef = useLatest(p.value);
  const report = useLatest(p.onValidity);
  /** Typed in since it was last committed. */
  const typed = useRef(false);
  const fail = useCallback(
    (msg: string | null) => {
      setErr(msg);
      report.current?.(msg === null);
    },
    [report],
  );
  useEffect(() => {
    // The field keeps its own text while typing; a new value from outside (undo, a refused edit) replaces it.
    setText(showRef.current(p.value));
    fail(null);
    // `units`: the same value is written differently after a switch.
  }, [p.value, units, fail, showRef]);
  // A field that is no longer there cannot hold up its form.
  useEffect(() => () => report.current?.(true), [report]);

  function commit() {
    if (p.allowEmpty && text.trim() === '') {
      fail(null);
      if (p.value !== null) p.onEmpty?.();
      return;
    }
    // A length left as it is shown is the stored value itself, not the rounded number on screen.
    const v = p.integer ? (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null) : readLength(text, p.value, units);
    if (v === null) return fail(p.integer ? 'Whole number' : units === 'cm' ? 'e.g. 37.5 or 375 mm' : 'e.g. 14.75 or 14 3/4');
    if (p.allowZero ? v < 0 : v <= 0) return fail(p.allowZero ? 'Must be ≥ 0' : 'Must be > 0');
    // Nothing here is 50 m long: a slipped decimal point, or the wrong unit. The limit is round in the unit shown.
    const most = p.integer ? 2000 : fromUnits(units === 'cm' ? 5000 : 2000, units);
    if (v > most + 1e-9) return fail(p.integer ? 'Too large' : `At most ${len(most, units)}`);
    fail(null);
    setText(show(v));
    if (v !== p.value) {
      typed.current = false;
      p.onCommit(v);
      // If the parent declined or is asking for confirmation, show the real value again
      // (unless something new is being typed by then: that is not this commit's to undo).
      requestAnimationFrame(() => !typed.current && setText(showRef.current(valueRef.current)));
    }
  }

  const unit = p.suffix ?? unitSymbol(units);
  // What the field itself cannot read comes first; the form's complaint is about a value it could.
  const said = err ?? p.error ?? null;
  return (
    <label className={'field length' + (said ? ' has-err' : '')} htmlFor={id} title={p.title}>
      {p.label && <span className="field-label">{p.label}</span>}
      <span className={'length-wrap' + (unit ? '' : ' no-unit')} style={p.width ? { width: p.width } : undefined}>
        <input
          id={id}
          value={text}
          placeholder={p.placeholder}
          inputMode="decimal"
          onChange={(e) => {
            typed.current = true;
            setText(e.target.value);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // Swallow Enter so it can't also "click" a button that opens as a result (e.g. a confirm dialog).
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
            // Esc undoes what was typed; only an untouched field lets it through (to close a dialog, say).
            if (e.key === 'Escape' && (text !== shown || err)) {
              e.preventDefault();
              e.stopPropagation();
              setText(shown);
              fail(null);
            }
          }}
          aria-invalid={!!said}
          aria-label={p.label ? undefined : p.name}
        />
        {unit && <span className="unit">{unit}</span>}
      </span>
      {said && <span className="field-err">{said}</span>}
    </label>
  );
}

/**
 * Inches or centimetres: the one choice for the whole app (units.ts). `words` spells the units
 * out, where there is room; without it the control is the two symbols, for the top bar.
 */
export function UnitSwitch({ words, labelledBy }: { words?: boolean; labelledBy?: string }) {
  const units = useUnits();
  const name = useId();
  return (
    <div className={'seg-radio unit-switch' + (words ? '' : ' compact')} role="radiogroup" aria-label={labelledBy ? undefined : 'Units'} aria-labelledby={labelledBy}>
      {([['in', 'Inches'], ['cm', 'Centimetres']] as const).map(([u, word]) => (
        <label key={u} className={units === u ? 'on' : ''} title={words ? undefined : `Show and type sizes in ${word.toLowerCase()}`}>
          <input type="radio" name={name} checked={units === u} onChange={() => setUnits(u)} aria-label={word}
            // Chosen with the mouse, it gives focus back, so the shelf's plain-key shortcuts go on working.
            onClick={(e) => e.detail > 0 && e.currentTarget.blur()} />
          {words ? word : u}
        </label>
      ))}
    </div>
  );
}

/** The small print about the makers whose sizes are built in (catalog.ts). */
export function Affiliation() {
  return <p className="affiliation">{AFFILIATION}</p>;
}

/**
 * Tracks which length fields of a form currently hold unreadable text, so the
 * form can refuse to submit instead of silently using the previous value.
 */
export function useFormValidity() {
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

export function TextField(p: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  rows?: number;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{p.label}</span>
      {p.multiline ? (
        <textarea id={id} value={p.value} placeholder={p.placeholder} rows={p.rows ?? 4} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input id={id} value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
      )}
    </label>
  );
}

export function Swatches(p: { value: string | null; onChange: (c: string | null) => void; typeColor?: string }) {
  return (
    <div className="swatches" role="group" aria-label="Colour">
      {p.typeColor && (
        <button type="button" className={'swatch swatch-default' + (p.value === null ? ' on' : '')} style={{ background: p.typeColor }}
          onClick={() => p.onChange(null)} title="Use the bin type's colour" aria-label="Bin type colour" aria-pressed={p.value === null}>
          ⟲
        </button>
      )}
      {PALETTE.map((c) => (
        <button type="button" key={c.hex} className={'swatch' + (p.value === c.hex ? ' on' : '')} style={{ background: c.hex }} onClick={() => p.onChange(c.hex)}
          aria-label={c.name} aria-pressed={p.value === c.hex} title={c.name} />
      ))}
      <label className="swatch swatch-custom" title="Pick any colour">
        <input type="color" value={p.value ?? p.typeColor ?? '#64748b'} onChange={(e) => p.onChange(e.target.value)} aria-label="Custom colour" />
      </label>
    </div>
  );
}

export function MiniBin({ color, w, h }: { color: string; w: number; h: number }) {
  const s = 28 / Math.max(w, h * 1.3, 1);
  const W = Math.max(8, w * s);
  const H = Math.max(6, Math.min(22, h * s));
  return (
    <svg width={32} height={24} viewBox="0 0 32 24" aria-hidden>
      <rect x={(32 - W) / 2} y={24 - H} width={W} height={H} rx={1.5} fill={color} fillOpacity={0.22} stroke={color} />
      <rect x={(32 - W) / 2 + 1.5} y={24 - H + 1.2} width={W - 3} height={Math.max(2, H * 0.32)} rx={1} fill={color} />
    </svg>
  );
}

/** A bin drawn to a shared scale so sizes compare visually. */
export function BinGlyph({ color, w, h, maxW, maxH, item }: { color: string; w: number; h: number; maxW: number; maxH: number; item?: boolean }) {
  const BW = 40;
  const BH = 26;
  const s = Math.min((BW - 2) / maxW, (BH - 2) / maxH);
  const W = Math.max(5, w * s);
  const H = Math.max(4, h * s);
  const x = (BW - W) / 2;
  const y = BH - H - 0.5;
  return (
    <svg width={BW} height={BH} viewBox={`0 0 ${BW} ${BH}`} aria-hidden className="glyph">
      {item ? (
        <>
          <rect x={x} y={y} width={W} height={H} rx={2} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={1} />
          <rect x={x} y={y} width={Math.min(2.5, W / 4)} height={H} rx={1} fill={color} />
        </>
      ) : (
        <>
          <rect x={x} y={y} width={W} height={H} rx={2} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={1} />
          <rect x={x + Math.min(1.6, W * 0.1)} y={y + 1.1} width={Math.max(2, W - Math.min(3.2, W * 0.2))} height={Math.max(1.6, H * 0.3)} rx={1.2} fill={color} />
        </>
      )}
    </svg>
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  checked?: boolean;
}

/** Small dropdown menu. */
export function Menu({ trigger, items, align = 'end', label }: { trigger: ReactNode; items: MenuItem[]; align?: 'start' | 'end'; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button ref={triggerRef} className={'btn btn-ghost' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((o) => !o)}>
        {trigger}
      </button>
      {open && (
        <div className={'menu menu-' + align} role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" className="menu-item"
              onClick={() => {
                setOpen(false);
                // The item is about to disappear: hand focus back to the button that opened the menu.
                triggerRef.current?.focus();
                it.onClick();
              }}>
              <span className="menu-icon">{it.icon}</span>
              <span className="menu-label">{it.label}</span>
              {it.checked && <span className="menu-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Contents as removable chips; type + Enter to add. Stored as newline-separated text. */
export function ChipsInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('');
  const items = value.split('\n').map((s) => s.trim()).filter(Boolean);
  const set = (list: string[]) => onChange(list.join('\n'));
  function add(text: string) {
    const parts = text.split(/\n/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) set([...items, ...parts]);
    setDraft('');
  }
  return (
    <div className="chips" onClick={(e) => e.currentTarget.querySelector('input')?.focus()}>
      {items.map((it, i) => (
        <span className="chip-item" key={i + it}>
          {it}
          <button type="button" aria-label={`Remove ${it}`} onClick={(e) => { e.stopPropagation(); set(items.filter((_, j) => j !== i)); }}>
            <X size={12} />
          </button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={items.length ? 'Add another…' : placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && items.length) {
            set(items.slice(0, -1));
          }
        }}
        onBlur={() => draft.trim() && add(draft)}
        onPaste={(e) => {
          const t = e.clipboardData.getData('text');
          if (t.includes('\n')) {
            e.preventDefault();
            add(t);
          }
        }}
        aria-label="Add contents"
      />
    </div>
  );
}
