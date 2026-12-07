/**
 * Parse tape-measure style input into inches:
 *   "14.75", "14 3/4", "14-3/4", "14¾", "3/4", '14 3/4"', "14 3/4 in", "1' 2", "2ft"
 * Returns null if it can't be read.
 */
const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅓': 1 / 3, '⅔': 2 / 3 };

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
  m = /^\d*\.?\d+$/.exec(s);
  return m ? Number(s) : null;
}

export function parseInches(input: string): number | null {
  let s = input.trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
  if (!s) return null;
  let feet = 0;
  const ft = /^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(.*)$/.exec(s);
  if (ft) {
    feet = Number(ft[1]);
    s = ft[2];
  }
  s = s.replace(/\s*(?:"|in|inch|inches)\s*$/, '').trim();
  const v = parsePart(s);
  if (v === null) return null;
  const total = feet * 12 + v;
  return Number.isFinite(total) ? Math.round(total * 10000) / 10000 : null;
}
