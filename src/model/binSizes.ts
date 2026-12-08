/**
 * Building a list of bin sizes one row at a time: from a maker's preset, or from nothing.
 * The same rules serve the setup (a list with no layout around it yet) and Setup → Bin sizes.
 *
 * A row made from a preset keeps the preset's id, so the list knows the preset is in it however
 * the row has been edited since (measured and corrected, renamed, recoloured). Deleting the row
 * is what makes the preset available again.
 */
import { PALETTE, uid } from './defaults';
import { presetTypeId, type BinPreset } from './presets';
import type { BinType } from './types';

type Types = ReadonlyArray<BinType>;
const key = (code: string) => code.trim().toUpperCase();

/** Whether a row made from this preset is in the list. */
export const hasPreset = (types: Types, preset: BinPreset): boolean => types.some((t) => t.id === presetTypeId(preset));

/** A code no row has: the one asked for, or XL-2, XL-3… if it is taken. Codes differ by more than case. */
export function freeCode(code: string, types: Types): string {
  const taken = new Set(types.map((t) => key(t.code)));
  if (!taken.has(key(code))) return code;
  for (let i = 2; ; i++) if (!taken.has(key(`${code}-${i}`))) return `${code}-${i}`;
}

/**
 * The colour for a new row: the one asked for if no row has it, else the palette colour that the
 * fewest rows have (the first of them). So rows differ in colour until the palette runs out.
 */
export function freeColor(types: Types, wanted?: string): string {
  const used = new Map<string, number>();
  for (const t of types) used.set(t.color.toLowerCase(), (used.get(t.color.toLowerCase()) ?? 0) + 1);
  const count = (hex: string) => used.get(hex.toLowerCase()) ?? 0;
  if (wanted && count(wanted) === 0) return wanted;
  let best = PALETTE[0].hex;
  for (const c of PALETTE) if (count(c.hex) < count(best)) best = c.hex;
  return wanted && count(wanted) === count(best) ? wanted : best;
}

/**
 * Rows for these presets, to append to `types`: nothing owned, no stack overlap. A preset that is
 * in the list already is left out. A code or colour that is taken is changed to one that is free.
 */
export function presetRows(types: Types, presets: ReadonlyArray<BinPreset>): BinType[] {
  const rows: BinType[] = [];
  for (const preset of presets) {
    const have = [...types, ...rows];
    if (hasPreset(have, preset)) continue;
    rows.push({
      id: presetTypeId(preset),
      code: freeCode(preset.code, have),
      name: preset.name,
      w: preset.w,
      d: preset.d,
      h: preset.h,
      overlap: 0,
      owned: null,
      color: freeColor(have, preset.color),
    });
  }
  return rows;
}

/**
 * A row with nothing typed yet, for a list that is still being written (the setup): no code, no
 * name, and sizes of 0, which stand for "not measured yet". A layout cannot hold such a row.
 */
export function emptyBinType(types: Types): BinType {
  return { id: uid('bt-'), code: '', name: '', w: 0, d: 0, h: 0, overlap: 0, owned: null, color: freeColor(types) };
}

/**
 * A row with placeholder sizes for the owner to correct, for a layout in use, where every size
 * has to be a real one. Its code is "NEW", or "NEW2", "NEW3"… if that is taken.
 */
export function blankBinType(types: Types): BinType {
  let code = 'NEW';
  for (let i = 2; types.some((t) => key(t.code) === code); i++) code = `NEW${i}`;
  return { id: uid('bt-'), code, name: 'New bin type', w: 10, d: 10, h: 5, overlap: 0, owned: null, color: freeColor(types) };
}
