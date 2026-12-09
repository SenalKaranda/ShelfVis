/**
 * Fitting text into the drawings without a DOM: widths come from a table of
 * Inter's advance widths, so the same code lays out the on-screen shelf and the
 * static exports. Sizes are in whatever unit the caller draws in (inches).
 */

/**
 * How far below `y` to put the baseline of a line of Inter so that `y` is its middle: what
 * dominant-baseline="central" does in Chromium and Firefox. Not that attribute itself: WebKit puts
 * such text lower inside a viewBox, by an amount that does not follow the font size (a third of a
 * letter on the shelf at Fit, enough for a name written above a thin item to run into it).
 */
export const MIDDLE = '0.38em';

/** Advance width of each printable ASCII character (space … ~) in Inter at weight 650, in em. */
const ASCII = [
  0.244, 0.33, 0.537, 0.646, 0.653, 1.01, 0.667, 0.333, 0.375, 0.375, 0.549, 0.676, 0.326, 0.467, 0.326, 0.384, 0.667, 0.427, 0.626, 0.641,
  0.671, 0.617, 0.645, 0.579, 0.646, 0.645, 0.326, 0.336, 0.676, 0.676, 0.676, 0.551, 1.008, 0.737, 0.661, 0.738, 0.722, 0.606, 0.587, 0.75,
  0.746, 0.279, 0.582, 0.711, 0.565, 0.927, 0.761, 0.77, 0.646, 0.775, 0.655, 0.653, 0.664, 0.734, 0.737, 1.029, 0.729, 0.722, 0.658, 0.375,
  0.384, 0.375, 0.484, 0.473, 0.358, 0.577, 0.627, 0.585, 0.627, 0.594, 0.394, 0.629, 0.618, 0.267, 0.267, 0.575, 0.267, 0.906, 0.617, 0.611,
  0.627, 0.627, 0.402, 0.555, 0.36, 0.618, 0.593, 0.845, 0.575, 0.595, 0.569, 0.462, 0.365, 0.462, 0.676,
];
const OTHER: Record<string, number> = { '…': 0.98, '″': 0.53, '×': 0.68, '—': 1, '–': 0.5, '·': 0.33, '’': 0.3, '‘': 0.3, '“': 0.52, '”': 0.52 };
/** Anything not in the tables (accents, other scripts, emoji): assumed wide, so text is cut short rather than spilling out. */
const UNKNOWN = 0.8;
const ELLIPSIS = '…';

/** Width of `s` in em. Lighter weights are a little narrower; the bold table is used for all, which errs on the safe side. */
export function emWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += c >= 32 && c < 127 ? ASCII[c - 32] : (OTHER[ch] ?? (c >= 0xc0 && c < 0x250 ? 0.74 : UNKNOWN));
  }
  return w;
}

/** `s` cut to at most `maxEm` wide, ending in an ellipsis if anything was cut. Empty when not even one character fits. */
export function truncate(s: string, maxEm: number): string {
  if (emWidth(s) <= maxEm) return s;
  const chars = Array.from(s);
  let w = OTHER[ELLIPSIS];
  let n = 0;
  for (; n < chars.length; n++) {
    const next = w + emWidth(chars[n]);
    if (next > maxEm) break;
    w = next;
  }
  const head = chars.slice(0, n).join('').trimEnd();
  return head ? head + ELLIPSIS : '';
}

/**
 * Break `s` into at most `maxLines` lines no wider than `maxEm`, at spaces.
 * Returns null if it does not fit whole, unless `cut` is set: then the last
 * line is truncated (and a single word too long for a line is cut).
 */
function wrap(s: string, maxEm: number, maxLines: number, cut = false): string[] | null {
  const words = s.trim().split(/\s+/).filter(Boolean);
  if (!words.length || maxLines < 1) return cut ? [] : null;
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const tryLine = line ? `${line} ${words[i]}` : words[i];
    if (emWidth(tryLine) <= maxEm) {
      line = tryLine;
      continue;
    }
    if (lines.length === maxLines - 1 || !line) {
      // No further line to move on to, or one word wider than a whole line.
      if (!cut) return null;
      const rest = truncate([tryLine, ...words.slice(i + 1)].join(' '), maxEm);
      return rest ? [...lines, rest] : lines;
    }
    lines.push(line);
    line = words[i];
    if (emWidth(line) > maxEm) {
      if (!cut) return null;
      const rest = truncate(words.slice(i).join(' '), maxEm);
      return rest ? [...lines, rest] : lines;
    }
  }
  return [...lines, line];
}

/** One line of a fitted label. `dy` is its centre, measured from the centre of the box. */
export interface LabelLine {
  s: string;
  size: number;
  dy: number;
  kind: 'title' | 'id' | 'extra';
}

export interface LabelFit {
  /** Smallest size any line may be drawn at. */
  min: number;
  /** Largest size for the title. */
  max: number;
  /** The size the title would like to be, before fitting. */
  ideal: number;
}

const LINE = 1.2;
/** Secondary lines relative to the title. */
const ID_SCALE = 0.72;
const EXTRA_SCALE = 0.78;

/**
 * Lay a label out in a box `w` × `h`.
 *
 * The title gets the largest size from `ideal` down to `min` at which it fits
 * whole, on one line if it can and on two if the height allows; failing that it
 * is cut with an ellipsis at `min`. An ID and one extra line (contents, size)
 * are added underneath only where they fit at `min` or larger; the ID claims
 * its line before the title may take a second.
 *
 * Returns null when not even one line of `min` fits in the box.
 */
export function fitLabel(title: string, id: string | null, extra: string | null, w: number, h: number, fit: LabelFit): LabelLine[] | null {
  const min = fit.min;
  const top = Math.max(min, Math.min(fit.max, fit.ideal));
  if (w <= 0 || h < min * 1.05 || !title) return null;
  const sub = (f: number, k: number) => Math.max(min, f * k);
  const idAt = (f: number) => {
    if (!id) return 0;
    const s = sub(f, ID_SCALE);
    return emWidth(id) * s <= w && f * LINE + s * LINE <= h ? s : 0;
  };
  /** Lines the title may use at size f, after the ID has its line. */
  const titleLines = (f: number) => {
    const s = idAt(f);
    return Math.max(1, Math.min(2, Math.floor((h - (s ? s * LINE : 0)) / (f * LINE))));
  };
  const sizes: number[] = [];
  for (let f = top; f > min; f *= 0.94) sizes.push(f);
  sizes.push(min);

  let size = min;
  let lines: string[] | null = null;
  // 1. one line, without shrinking much; 2. two lines; 3. one line however small; 4. cut.
  const oneLine = (f: number) => (emWidth(title) * f <= w && f * 1.05 <= h ? [title] : null);
  for (const f of sizes) {
    if (f < top * 0.7) break;
    if ((lines = oneLine(f))) { size = f; break; }
  }
  if (!lines) {
    for (const f of sizes) {
      if (titleLines(f) < 2) continue;
      if ((lines = wrap(title, w / f, 2))) { size = f; break; }
    }
  }
  if (!lines) {
    for (const f of sizes) if ((lines = oneLine(f))) { size = f; break; }
  }
  if (!lines) {
    size = min;
    lines = wrap(title, w / min, titleLines(min), true) ?? [];
    if (!lines.length) return null;
  }

  const out: Array<Omit<LabelLine, 'dy'>> = lines.map((s) => ({ s, size, kind: 'title' as const }));
  let used = lines.length * size * LINE;
  const idSize = idAt(size);
  if (id && idSize && used + idSize * LINE <= h) {
    out.push({ s: id, size: idSize, kind: 'id' });
    used += idSize * LINE;
  }
  if (extra) {
    const s = sub(size, EXTRA_SCALE);
    const cutTo = used + s * LINE <= h ? truncate(extra, w / s) : '';
    // A cut that leaves almost nothing says nothing: leave the line out.
    if (cutTo && (cutTo === extra || Array.from(cutTo).length >= 5)) {
      out.push({ s: cutTo, size: s, kind: 'extra' });
      used += s * LINE;
    }
  }
  let y = -used / 2;
  return out.map((l) => {
    const dy = y + (l.size * LINE) / 2;
    y += l.size * LINE;
    return { ...l, dy };
  });
}
