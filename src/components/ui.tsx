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
          <button className="modal-x" onClick={p.onClose} aria-label="Close">×</button>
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
          onClick={() => p.onChange(null)} title="Use the bin type's colour" aria-label="Bin type colour">
          ⟲
        </button>
      )}
      {PALETTE.map((c) => (
        <button type="button" key={c} className={'swatch' + (p.value === c ? ' on' : '')} style={{ background: c }} onClick={() => p.onChange(c)} aria-label={c} title={c} />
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
