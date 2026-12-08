import { describe, expect, it } from 'vitest';
import { binTypes, emptyBins } from './bins';
import { BIN_GROUPS, CATALOG, catalogEntry, catalogLinesWithCode, groupLabel, groupTag, isCatalogId, LEGACY_READYSPACE } from './catalog';
import { defaultLayout, PALETTE } from './defaults';
import { structuralProblems, validateLayout } from './rules';
import { sized } from './sized';

const [READYSPACE, AKROBINS] = CATALOG;
const sizes = (line: (typeof CATALOG)[number]) => Object.fromEntries(line.bins.map((t) => [t.code, [t.w, t.d, t.h]]));

describe('the built-in catalog', () => {
  it('ReadySpace: the seven sizes as on the product listings (W front × D depth × H), largest first', () => {
    expect(READYSPACE.label).toBe('ReadySpace');
    expect(READYSPACE.bins.map((b) => b.code)).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    expect(sizes(READYSPACE)).toEqual({
      XS: [4.125, 5.375, 3],
      S: [4.125, 7.375, 3],
      M: [5.5, 11, 5],
      MW: [11, 11, 5],
      MT: [8.25, 11, 7],
      L: [8.25, 14.75, 7],
      XL: [16.5, 14.75, 7],
    });
  });

  it('AkroBins: the twelve sizes of the line, coded by their whole model number', () => {
    expect(AKROBINS.label).toBe('AkroBins');
    expect(sizes(AKROBINS)).toEqual({
      '30210': [4.125, 5.375, 3],
      '30220': [4.125, 7.375, 3],
      '30224': [4.125, 10.875, 4],
      '30230': [5.5, 10.875, 5],
      '30234': [5.5, 14.75, 5],
      '30235': [11, 10.875, 5],
      '30239': [8.25, 10.875, 7],
      '30240': [8.25, 14.75, 7],
      '30250': [16.5, 14.75, 7],
      '30255': [16.5, 10.875, 5],
      '30260': [11, 18, 10],
      '30270': [16.5, 18, 11],
    });
    for (const t of AKROBINS.bins) {
      expect(t.name).toBe(`AkroBin ${t.code}`);
      // the code it had before: data saved with it is still this size (bins.ts, catalogTwin)
      expect(t.oldCode).toBe(t.code.slice(2));
    }
  });

  it('every entry has an id that says what it is, and the ids never change', () => {
    // Layouts and files refer to catalog sizes by these: changing one orphans every stack of it.
    expect(READYSPACE.bins.map((b) => b.id)).toEqual(['rs-xl', 'rs-l', 'rs-mw', 'rs-mt', 'rs-m', 'rs-s', 'rs-xs']);
    expect(AKROBINS.bins.map((b) => b.id)).toEqual([
      'akro-30210', 'akro-30220', 'akro-30224', 'akro-30230', 'akro-30234', 'akro-30235', 'akro-30239', 'akro-30240', 'akro-30250', 'akro-30255', 'akro-30260', 'akro-30270',
    ]);
    const all = CATALOG.flatMap((l) => l.bins);
    expect(new Set(all.map((b) => b.id)).size).toBe(19);
  });

  it.each(CATALOG.map((l) => [l.label, l] as const))('%s: codes, names and colours differ within the line, and every size is a real one', (_label, line) => {
    for (const key of ['code', 'name', 'color'] as const) expect(new Set(line.bins.map((t) => t[key])).size).toBe(line.bins.length);
    for (const t of line.bins) {
      for (const n of [t.w, t.d, t.h]) expect(n).toBeGreaterThan(0);
      // the code has to fit a bin badge
      expect(t.code).toMatch(/^[A-Z0-9]{1,6}$/);
      expect(PALETTE.map((c) => c.hex)).toContain(t.color);
    }
  });

  it('looks an entry up by id, with the line it is in', () => {
    expect(catalogEntry('rs-mt')).toMatchObject({ line: { id: 'readyspace' }, bin: { code: 'MT', w: 8.25, d: 11, h: 7 } });
    expect(catalogEntry('akro-30239')?.line.label).toBe('AkroBins');
    expect(catalogEntry('bt-xl')).toBeUndefined();
    expect([isCatalogId('rs-xl'), isCatalogId('akro-30270'), isCatalogId('bt-xl'), isCatalogId('')]).toEqual([true, true, false, false]);
  });

  it('says which lines have a code, however it is typed', () => {
    expect(catalogLinesWithCode('xl ').map((l) => l.label)).toEqual(['ReadySpace']);
    expect(catalogLinesWithCode('30250').map((l) => l.label)).toEqual(['AkroBins']);
    expect(catalogLinesWithCode('TOTE')).toEqual([]);
    expect(catalogLinesWithCode('')).toEqual([]);
  });

  it('the groups a size can be in: the two lines, then Custom bins', () => {
    expect(BIN_GROUPS).toEqual([{ id: 'readyspace', label: 'ReadySpace' }, { id: 'akrobins', label: 'AkroBins' }, { id: 'mine', label: 'Custom bins' }]);
    expect(groupLabel('mine')).toBe('Custom bins');
    // in a word, where the line is about a bin already
    expect(groupTag('mine')).toBe('Custom');
    expect(groupTag('akrobins')).toBe('AkroBins');
  });

  it('the ids older layouts used for the ReadySpace sizes each lead to the entry with the same code', () => {
    expect(Object.keys(LEGACY_READYSPACE)).toEqual(['bt-xl', 'bt-l', 'bt-mw', 'bt-mt', 'bt-m', 'bt-s', 'bt-xs']);
    for (const [old, now] of Object.entries(LEGACY_READYSPACE)) expect(catalogEntry(now)?.bin.code).toBe(old.slice(3).toUpperCase());
  });
});

describe('the catalog as bin sizes', () => {
  it('with nothing of one’s own, the bin sizes are the catalog: 7 + 12, no overlap, nothing owned', () => {
    const types = binTypes(emptyBins());
    expect(types.map((t) => t.group)).toEqual([...Array<string>(7).fill('readyspace'), ...Array<string>(12).fill('akrobins')]);
    expect(types.map((t) => t.id)).toEqual(CATALOG.flatMap((l) => l.bins.map((b) => b.id)));
    for (const t of types) expect(t).toMatchObject({ overlap: 0, owned: null });
    expect(types[0]).toEqual({ id: 'rs-xl', group: 'readyspace', code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, overlap: 0, owned: null, color: '#2563eb' });
  });

  it('a layout seen with them has nothing wrong with it', () => {
    const layout = sized(defaultLayout(), binTypes(emptyBins()));
    expect(structuralProblems(layout)).toEqual([]);
    expect(validateLayout(layout)).toEqual([]);
  });

  it('each call gives its own list, so nothing can change the catalog through it', () => {
    binTypes(emptyBins())[0].w = 99;
    expect(binTypes(emptyBins())[0].w).toBe(16.5);
    expect(READYSPACE.bins[0].w).toBe(16.5);
  });
});
