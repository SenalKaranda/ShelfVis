import { describe, expect, it } from 'vitest';
import { defaultLayout, PALETTE } from './defaults';
import { BIN_PRESETS, presetBinTypes, SHELVING_PRESETS } from './presets';
import { structuralProblems, validateLayout } from './rules';

const sizes = (id: 'readyspace' | 'akrobins') => Object.fromEntries(presetBinTypes(id).map((t) => [t.code, [t.w, t.d, t.h]]));

describe('bin presets', () => {
  it('ReadySpace: the seven sizes as on the product listings (W front × D depth × H)', () => {
    expect(sizes('readyspace')).toEqual({
      XS: [4.125, 5.375, 3],
      S: [4.125, 7.375, 3],
      M: [5.5, 11, 5],
      MW: [11, 11, 5],
      MT: [8.25, 11, 7],
      L: [8.25, 14.75, 7],
      XL: [16.5, 14.75, 7],
    });
  });

  it('AkroBins: the twelve sizes of the line, coded by model number without its "30"', () => {
    expect(sizes('akrobins')).toEqual({
      '210': [4.125, 5.375, 3],
      '220': [4.125, 7.375, 3],
      '224': [4.125, 10.875, 4],
      '230': [5.5, 10.875, 5],
      '234': [5.5, 14.75, 5],
      '235': [11, 10.875, 5],
      '239': [8.25, 10.875, 7],
      '240': [8.25, 14.75, 7],
      '250': [16.5, 14.75, 7],
      '255': [16.5, 10.875, 5],
      '260': [11, 18, 10],
      '270': [16.5, 18, 11],
    });
    for (const t of presetBinTypes('akrobins')) expect(t.name).toBe(`AkroBin 30${t.code}`);
  });

  it.each(BIN_PRESETS.map((s) => [s.label, s] as const))('%s: codes and ids are unique, every size is positive, nothing sinks, nothing is owned', (_label, set) => {
    const types = presetBinTypes(set.id);
    expect(types).toHaveLength(set.bins.length);
    expect(new Set(types.map((t) => t.code)).size).toBe(types.length);
    expect(new Set(types.map((t) => t.id)).size).toBe(types.length);
    expect(new Set(types.map((t) => t.name)).size).toBe(types.length);
    expect(new Set(types.map((t) => t.color)).size).toBe(types.length);
    for (const t of types) {
      for (const n of [t.w, t.d, t.h]) expect(n).toBeGreaterThan(0);
      // the code has to fit the field that edits it, and a bin badge
      expect(t.code).toMatch(/^[A-Z0-9]{1,6}$/);
      expect(t.overlap).toBe(0);
      expect(t.owned).toBeNull();
      expect(PALETTE.map((c) => c.hex)).toContain(t.color);
    }
    // a layout made of them has nothing wrong with it
    const layout = { ...defaultLayout(), binTypes: types };
    expect(structuralProblems(layout)).toEqual([]);
    expect(validateLayout(layout)).toEqual([]);
  });

  it('each call gives its own copies', () => {
    const a = presetBinTypes('readyspace');
    a[0].w = 99;
    expect(presetBinTypes('readyspace')[0].w).toBe(16.5);
  });

  it('a new layout starts with the ReadySpace sizes, largest first', () => {
    const l = defaultLayout();
    expect(l.binTypes).toEqual(presetBinTypes('readyspace'));
    expect(l.binTypes.map((t) => t.code)).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    expect(l.binTypes.find((t) => t.code === 'MT')).toMatchObject({ w: 8.25, d: 11, h: 7 });
    expect(l.binTypes.find((t) => t.code === 'L')).toMatchObject({ w: 8.25, d: 14.75, h: 7 });
  });
});

describe('shelving presets', () => {
  it('are the nominal footprints of common wire and steel garage units: width × depth only', () => {
    expect(SHELVING_PRESETS.map((p) => [p.name, p.w, p.d])).toEqual([
      ['Wire shelving 36 × 14', 36, 14],
      ['Wire shelving 36 × 18', 36, 18],
      ['Wire shelving 48 × 18', 48, 18],
      ['Wire shelving 48 × 24', 48, 24],
      ['Wire shelving 60 × 24', 60, 24],
      ['Wire shelving 72 × 24', 72, 24],
      ['Steel garage shelving 48 × 24', 48, 24],
      ['Steel garage shelving 42 × 18', 42, 18],
    ]);
    expect(new Set(SHELVING_PRESETS.map((p) => p.id)).size).toBe(SHELVING_PRESETS.length);
    // no preset claims a clear height: nobody publishes one
    for (const p of SHELVING_PRESETS) expect(Object.keys(p).sort()).toEqual(['d', 'id', 'kind', 'name', 'w']);
  });
});
