import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { PALETTE } from '../model/defaults';
import { fmt } from '../model/rules';
import { parseInches } from '../model/units';

export function Modal(p: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(p.onClose);
  close.current = p.onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not(.modal-x)');
    first?.focus();
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className={'modal' + (p.wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={p.title} ref={ref}>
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
 * Inch input that accepts tape-measure fractions ("14 3/4", "14¾").
 * Commits on blur / Enter; shows the problem inline when invalid.
 */
export function InchField(p: {
  label?: string;
  value: number | null;
  onCommit: (v: number) => void;
  min?: number;
  allowZero?: boolean;
  allowEmpty?: boolean;
  onEmpty?: () => void;
  width?: number;
  title?: string;
  integer?: boolean;
  suffix?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(p.value === null ? '' : fmt(p.value));
  const [err, setErr] = useState<string | null>(null);
  const valueRef = useRef(p.value);
  valueRef.current = p.value;
  useEffect(() => {
    setText(p.value === null ? '' : fmt(p.value));
    setErr(null);
  }, [p.value]);

  function commit() {
    if (p.allowEmpty && text.trim() === '') {
      setErr(null);
      if (p.value !== null) p.onEmpty?.();
      return;
    }
    const v = p.integer ? (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null) : parseInches(text);
    const min = p.min ?? 0;
    if (v === null) return setErr(p.integer ? 'Whole number' : 'e.g. 14.75 or 14 3/4');
    if (p.allowZero ? v < min : v <= min) return setErr(p.allowZero ? `Must be ≥ ${min}` : `Must be > ${min}`);
    if (v > 2000) return setErr('Too large');
    setErr(null);
    setText(fmt(v));
    if (v !== p.value) {
      p.onCommit(v);
      // If the parent declined or is asking for confirmation, show the real value again.
      requestAnimationFrame(() => setText(valueRef.current === null ? '' : fmt(valueRef.current)));
    }
  }

  return (
    <label className={'field inch' + (err ? ' has-err' : '')} htmlFor={id} title={p.title}>
      {p.label && <span className="field-label">{p.label}</span>}
      <span className="inch-wrap">
        <input
          id={id}
          value={text}
          placeholder={p.placeholder}
          style={p.width ? { width: p.width } : undefined}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // Swallow Enter so it can't also "click" a button that opens as a result (e.g. a confirm dialog).
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              setText(p.value === null ? '' : fmt(p.value));
              setErr(null);
            }
          }}
          aria-invalid={!!err}
        />
        {p.suffix !== '' && <span className="unit">{p.suffix ?? 'in'}</span>}
      </span>
      {err && <span className="field-err">{err}</span>}
    </label>
  );
}

export function TextField(p: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  rows?: number;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{p.label}</span>
      {p.multiline ? (
        <textarea id={id} value={p.value} placeholder={p.placeholder} rows={p.rows ?? 4} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input id={id} ref={p.inputRef} value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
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
  hint?: string;
  danger?: boolean;
  checked?: boolean;
}

/** Small dropdown menu. */
export function Menu({ trigger, items, align = 'end', label }: { trigger: ReactNode; items: MenuItem[]; align?: 'start' | 'end'; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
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
      <button className={'btn btn-ghost' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((o) => !o)}>
        {trigger}
      </button>
      {open && (
        <div className={'menu menu-' + align} role="menu">
          {items.map((it) => (
            <button key={it.label} role="menuitem" className={'menu-item' + (it.danger ? ' danger' : '')} onClick={() => { setOpen(false); it.onClick(); }}>
              <span className="menu-icon">{it.icon}</span>
              <span className="menu-label">{it.label}</span>
              {it.checked && <span className="menu-check">✓</span>}
              {it.hint && <kbd>{it.hint}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string; icon?: ReactNode; title?: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} title={o.title}>
          {o.icon}
          {o.label}
        </button>
      ))}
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
    <div className="chips" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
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
