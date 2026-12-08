/**
 * Lengths as people read and type them. Everything the app stores is in inches (types.ts); the
 * unit here is only how a length is shown and what a bare number typed into a field means.
 *
 * The unit is one preference for the whole app, not a property of a layout, so it is kept here,
 * beside the functions that need it, instead of being handed to every one of them. React reads it
 * through useUnits (state/useUnits.ts), which redraws when it changes.
 */
export type Units = 'in' | 'cm';

const CM_PER_INCH = 2.54;

let current: Units = 'in';
const listeners = new Set<() => void>();

export const getUnits = (): Units => current;

export function setUnits(units: Units): void {
  if (units === current) return;
  current = units;
  for (const tell of listeners) tell();
}

export function subscribeUnits(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A saved unit, if that is what `v` is. Anything else (an older file has none) is undefined: keep the choice in force. */
export const parseUnits = (v: unknown): Units | undefined => (v === 'in' || v === 'cm' ? v : undefined);

/** The countries that measure shelving in inches: the United States, Liberia and Myanmar. */
const IMPERIAL_REGIONS = new Set(['US', 'LR', 'MM']);

/**
 * The unit a first visit starts in, from the browser's languages (navigator.languages): inches for
 * the regions above, centimetres for every other. A language without a region ("en") counts as
 * its most likely one (en-US). With nothing to go on, centimetres.
 */
export function localeUnits(languages: ReadonlyArray<string>): Units {
  for (const tag of languages) {
    try {
      const locale = new Intl.Locale(tag);
      const region = locale.region ?? locale.maximize().region;
      if (region) return IMPERIAL_REGIONS.has(region) ? 'in' : 'cm';
    } catch {
      /* not a language tag: try the next */
    }
  }
  return 'cm';
}

/**
 * A stored length (inches) as a bare number in the unit in force.
 *  - inches: up to three decimals, 14.75 → "14.75", 17 → "17";
 *  - centimetres: at most one decimal and no trailing ".0", 16.5 → "41.9", 42 / 2.54 → "42".
 * Only what is shown is rounded. The stored number is never touched.
 */
export function fmt(n: number, units: Units = current): string {
  if (!Number.isFinite(n)) return '?';
  return units === 'cm' ? String(Math.round(n * CM_PER_INCH * 10) / 10) : String(Math.round(n * 1000) / 1000);
}

/** A length with its unit, as the app shows it: 14.75″ or 37.5 cm. */
export const len = (n: number, units: Units = current): string => (units === 'cm' ? `${fmt(n, units)} cm` : `${fmt(n, units)}″`);

/** The same for plain text (messages, the text export): 14.75" or 37.5 cm. */
export const lenText = (n: number, units: Units = current): string => (units === 'cm' ? `${fmt(n, units)} cm` : `${fmt(n, units)}"`);

/** Several lengths that share one unit: "16.5 × 14.75 × 7" (`by` is what goes between them). */
export const sizes = (ns: ReadonlyArray<number>, by = ' × ', units: Units = current): string => ns.map((n) => fmt(n, units)).join(by);

/** The unit's symbol, for after a size or beside a field: "in" or "cm". */
export const unitSymbol = (units: Units = current): string => units;

/** The unit in words, for what is read out: "inches" or "centimetres". */
export const unitWord = (units: Units = current): string => (units === 'cm' ? 'centimetres' : 'inches');

const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅓': 1 / 3, '⅔': 2 / 3 };

/** A number as it is written on a tape measure or a spec sheet: "14.75", "14,75", "14 3/4", "14-3/4", "14¾", "3/4". */
function parsePart(s: string): number | null {
  s = s.trim();
  if (!s) return 0;
  for (const [ch, v] of Object.entries(VULGAR)) {
    if (s.endsWith(ch)) {
      const whole = s.slice(0, -ch.length).trim().replace(/-$/, '');
      const w = whole ? Number(whole) : 0;
      return Number.isFinite(w) ? w + v : null;
    }
  }
  let m = /^(\d+(?:\.\d+)?)?[\s-]*(\d+)\/(\d+)$/.exec(s);
  if (m) {
    const den = Number(m[3]);
    if (!den) return null;
    return (m[1] ? Number(m[1]) : 0) + Number(m[2]) / den;
  }
  // A decimal comma, as most of the metric world writes it.
  m = /^(\d*)[.,]?(\d+)$/.exec(s);
  return m ? Number(s.replace(',', '.')) : null;
}

/**
 * Read a typed length; the answer is in inches, or null if it can't be read.
 *
 * A bare number is in `units` (the unit in force): "42" is 42 cm in centimetre mode and 42 in
 * in inch mode. A unit that is written always wins: mm, cm, in, ″ or ", and feet (', ft).
 * Fractions work with any of them: "14 3/4", "14¾", '14 3/4"', "1' 2", "37.5 cm", "375 mm".
 *
 * Inches are kept to four decimals, which is finer than any tape measure and tidies thirds.
 * Metric input is not rounded at all: 42 cm is 42 / 2.54 exactly, so it reads as 42 again.
 */
export function parseLength(input: string, units: Units = current): number | null {
  let s = input.trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
  if (!s) return null;
  const metric = /^(.*\S)\s*(mm|cm)$/.exec(s);
  if (metric) return fromCm(metric[1], metric[2] === 'mm' ? 10 : 1);
  let feet = 0;
  const ft = /^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(.*)$/.exec(s);
  if (ft) {
    feet = Number(ft[1]);
    s = ft[2];
  }
  const bare = s.replace(/\s*(?:"|in|inch|inches)\s*$/, '').trim();
  // Nothing says inches: the number is in the unit in force.
  if (!ft && bare === s && units === 'cm') return fromCm(s, 1);
  const v = parsePart(bare);
  if (v === null) return null;
  const total = feet * 12 + v;
  return Number.isFinite(total) ? Math.round(total * 10000) / 10000 : null;
}

/** `per` is how many of the typed unit make a centimetre (10 for millimetres). Dividing by 10 first keeps 420 mm the same number as 42 cm. */
function fromCm(text: string, per: number): number | null {
  const v = parsePart(text);
  return v === null || !Number.isFinite(v) ? null : v / per / CM_PER_INCH;
}

/**
 * What a length field holds, in inches. Text that is exactly what the field shows for `value`
 * is that value, untouched: 16.5 in shows as "41.9" in centimetres, and leaving the field (or
 * switching units and back) must not turn it into 41.9 cm.
 */
export function readLength(text: string, value: number | null, units: Units = current): number | null {
  if (value !== null && text.trim() === fmt(value, units)) return value;
  return parseLength(text, units);
}

/** A whole number of the unit in force, as a stored length: 1 → 1 in, or 1 cm in inches. For steps and limits that should be round in the unit shown. */
export const fromUnits = (n: number, units: Units = current): number => (units === 'cm' ? n / CM_PER_INCH : n);

/** A stored length in the unit in force, not rounded: for drawing a ruler. */
export const toUnits = (n: number, units: Units = current): number => (units === 'cm' ? n * CM_PER_INCH : n);

/** The steps Drag snapping offers, in the unit in force (stored in inches like every length). */
export const snapSteps = (units: Units = current): number[] => (units === 'cm' ? [0.5, 1, 2] : [0.125, 0.25, 0.5, 1]).map((n) => fromUnits(n, units));

/** What a new layout snaps to: a quarter inch, or half a centimetre. */
export const defaultSnap = (units: Units = current): number => fromUnits(units === 'cm' ? 0.5 : 0.25, units);

/**
 * How to mark a ruler when one unit is `px` pixels wide: `label` is the distance between
 * numbers, `tick` between the small marks, both in the unit in force. Inches keep their tens,
 * with a mark at every inch. Centimetres take the smallest of 1, 2, 5, 10, 25, 50… whose numbers
 * have room (about 56 px each), and marks a fifth (or for the 25s, a 5 cm) apart that stay
 * at least 4 px from each other.
 */
export function rulerSteps(px: number, units: Units = current): { label: number; tick: number } {
  if (units === 'in') return { label: 10, tick: 1 };
  const label = [1, 2, 5, 10, 25, 50, 100, 250, 500].find((s) => s * px >= 56) ?? 1000;
  const tick = [1, 5, 10, 50, 100].find((s) => s * px >= 4 && label % s === 0) ?? label;
  return { label, tick };
}
