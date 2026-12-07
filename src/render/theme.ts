/** Colours used inside the SVG drawings (the UI chrome uses CSS variables). */
export interface DrawTheme {
  dark: boolean;
  bg: string;
  shelf: string;
  shelfOpen: string;
  shelfOpenStroke: string;
  frame: string;
  board: string;
  boardText: string;
  boardTextDim: string;
  ink: string;
  inkDim: string;
  guide: string;
  hold: string;
  holdStroke: string;
  select: string;
  highlight: string;
  error: string;
  ok: string;
  plan: string;
  planGrid: string;
}

export const LIGHT: DrawTheme = {
  dark: false,
  bg: '#ffffff',
  shelf: '#f3f4f6',
  shelfOpen: '#f9fafb',
  shelfOpenStroke: '#cbd5e1',
  frame: '#64748b',
  board: '#334155',
  boardText: '#ffffff',
  boardTextDim: '#cbd5e1',
  ink: '#0f172a',
  inkDim: '#586880', // 4.5:1 or better on shelf, plan and page backgrounds
  guide: '#94a3b8',
  hold: '#fafaf9',
  holdStroke: '#a8a29e',
  select: '#4f46e5',
  highlight: '#f59e0b',
  error: '#dc2626',
  ok: '#16a34a',
  plan: '#eef2f7',
  planGrid: '#dbe2ea',
};

export const DARK: DrawTheme = {
  dark: true,
  bg: '#0f1117',
  shelf: '#171a22',
  shelfOpen: '#141720',
  shelfOpenStroke: '#3a4150',
  frame: '#4b5563',
  board: '#2a303c',
  boardText: '#e5e7eb',
  boardTextDim: '#9ca3af',
  ink: '#f3f4f6',
  inkDim: '#9ca3af',
  guide: '#4b5563',
  hold: '#14161c',
  holdStroke: '#4b5563',
  select: '#a5b4fc',
  highlight: '#fbbf24',
  error: '#f87171',
  ok: '#4ade80',
  plan: '#151821',
  planGrid: '#232836',
};

function parse(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) as [number, number, number] : null;
}
const toHex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Mix two colours; t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number): string {
  const A = parse(a);
  const B = parse(b);
  if (!A || !B) return a;
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
}

/** Bin body / outline / mouth colours for a bin colour in a theme. */
export function binColors(color: string, th: DrawTheme) {
  return th.dark
    ? { body: mix(color, '#11141b', 0.72), stroke: mix(color, '#ffffff', 0.1), mouth: color, text: '#f3f4f6', textDim: '#cbd5e1' }
    : { body: mix(color, '#ffffff', 0.84), stroke: mix(color, '#000000', 0.08), mouth: color, text: '#0f172a', textDim: '#475569' };
}

/** Pick black or white text for a solid background. */
export function onColor(color: string): string {
  const c = parse(color);
  if (!c) return '#fff';
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0f172a' : '#ffffff';
}
