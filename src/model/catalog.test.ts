import { describe, expect, it } from 'vitest';
import { binTypes, emptyBins } from './bins';
import { AFFILIATION, BIN_GROUPS, CATALOG, catalogEntry, catalogLinesWithCode, groupLabel, groupTag, isCatalogId, LEGACY_READYSPACE, LID_GROUPS } from './catalog';
import { defaultLayout, PALETTE } from './defaults';
import { structuralProblems, validateLayout } from './rules';
import { sized } from './sized';

const [READYSPACE, AKROBINS, SAMLA, STERILITE] = CATALOG;
const sizes = (line: (typeof CATALOG)[number]) => Object.fromEntries(line.bins.map((t) => [t.code, [t.w, t.d, t.h]]));

describe('the built-in catalog', () => {
  it('ReadySpace: the seven sizes (W front × D depth × H), largest first', () => {
    expect(READYSPACE.label).toBe('ReadySpace');
    expect(READYSPACE.bins.map((b) => b.code)).toEqual(['XL', 'L', 'MW', 'MT', 'M', 'S', 'XS']);
    expect(sizes(READYSPACE)).toEqual({
      XS: [4.125, 5.375, 3],
      S: [4.125, 7.375, 3],
      M: [5.5, 10.875, 5],
      MW: [11, 10.875, 5],
      MT: [8.25, 10.875, 7],
      L: [8.25, 14.75, 7],
      XL: [16.5, 14.75, 7],
    });
  });

  it('ReadySpace: each size is the maker’s size of the AkroBin it matches, not a retail listing’s rounded one', () => {
    const same = { XL: '30250', L: '30240', MW: '30235', MT: '30239', M: '30230', S: '30220', XS: '30210' };
    for (const b of READYSPACE.bins) {
      const a = AKROBINS.bins.find((x) => x.code === same[b.code as keyof typeof same])!;
      expect([b.w, b.d, b.h], b.code).toEqual([a.w, a.d, a.h]);
    }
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
    expect(SAMLA.bins.map((b) => b.id)).toEqual(['samla-1l', 'samla-5l', 'samla-11l', 'samla-22l', 'samla-45l', 'samla-65l', 'samla-55l', 'samla-130l']);
    expect(STERILITE.bins.map((b) => b.id)).toEqual([
      'sterilite-4242', 'sterilite-4243', 'sterilite-4244', 'sterilite-4246', 'sterilite-4260', 'sterilite-4248', 'sterilite-4265',
      'sterilite-1751', 'sterilite-1753', 'sterilite-1763', 'sterilite-1755', 'sterilite-1757',
      'sterilite-3932', 'sterilite-3933', 'sterilite-3934', 'sterilite-3938',
    ]);
    const all = CATALOG.flatMap((l) => l.bins);
    expect(new Set(all.map((b) => b.id)).size).toBe(43);
  });

  it('IKEA SAMLA: the eight boxes with their lids on, coded by their litres and named in litres and gallons', () => {
    expect(SAMLA.label).toBe('IKEA SAMLA');
    // the footprint is the lid's where that is the larger, and the height is the box plus its lid
    expect(sizes(SAMLA)).toEqual({
      S1L: [7, 5.5, 4],
      S5L: [11, 7.75, 6],
      S11L: [15.5, 11.25, 6],
      S22L: [15.5, 11.25, 11.5],
      S45L: [22.5, 15.5, 11.75],
      S65L: [22.5, 15.5, 17.25],
      S55L: [31, 22.5, 8],
      S130L: [31, 22.5, 18],
    });
    expect(SAMLA.bins.map((b) => b.name)).toEqual([
      'SAMLA 1 l / 0.3 gal', 'SAMLA 5 l / 1 gal', 'SAMLA 11 l / 3 gal', 'SAMLA 22 l / 6 gal', 'SAMLA 45 l / 12 gal', 'SAMLA 65 l / 17 gal', 'SAMLA 55 l / 15 gal', 'SAMLA 130 l / 34 gal',
    ]);
    for (const b of SAMLA.bins) expect(b.id).toBe(`samla-${b.code.slice(1).toLowerCase()}`);
  });

  it('Sterilite: sixteen clear boxes in three series, coded by their model number', () => {
    expect(STERILITE.label).toBe('Sterilite');
    expect(sizes(STERILITE)).toEqual({
      '4242': [13.625, 8, 4.625],
      '4243': [16.5, 11.25, 5.375],
      '4244': [16.5, 11.25, 9],
      '4246': [23.125, 16.625, 5.875],
      '4260': [29.375, 18, 6],
      '4248': [23.125, 16.625, 12],
      '4265': [29.375, 18, 13.625],
      '1751': [14.125, 7.75, 4.875],
      '1753': [17, 11.125, 6.5],
      '1763': [17, 11.125, 12.75],
      '1755': [23.625, 16.375, 6.5],
      '1757': [23.625, 16.375, 13.25],
      '3932': [15, 11.875, 10.625],
      '3933': [17.75, 14.75, 11.625],
      '3934': [23.125, 15.625, 13],
      '3938': [26.125, 19.375, 13],
    });
    const series = [...new Set(STERILITE.bins.map((b) => b.series))];
    expect(series).toEqual(['Storage Box', 'ClearView Latch', 'Gasket Box']);
    expect(series.map((x) => STERILITE.bins.filter((b) => b.series === x).length)).toEqual([7, 5, 4]);
    for (const b of STERILITE.bins) {
      expect(b.id).toBe(`sterilite-${b.code}`);
      expect(b.name).toMatch(/^Sterilite \d+ Qt /);
    }
  });

  it('a lidded box is listed with its long side as the width, which goes across the front', () => {
    for (const line of [SAMLA, STERILITE]) for (const b of line.bins) expect(b.w).toBeGreaterThanOrEqual(b.d);
  });

  it('the front-opening lines are marked; the lidded ones are not, and are drawn with a lid', () => {
    expect(CATALOG.map((l) => [l.id, l.frontOpening, l.lidded])).toEqual([['readyspace', true, false], ['akrobins', true, false], ['samla', false, true], ['sterilite', false, true]]);
    const types = binTypes(emptyBins());
    expect(types.filter((t) => t.frontOpening).map((t) => t.group)).toEqual([...Array<string>(7).fill('readyspace'), ...Array<string>(12).fill('akrobins')]);
    expect(types.filter((t) => t.lidded).length).toBe(24);
  });

  it('lid groups: only the ones a maker states, each of sizes with one footprint; every other size has none', () => {
    expect(LID_GROUPS).toEqual([
      { id: 'samla-11-22', label: 'IKEA SAMLA S11L, S22L', codes: ['S11L', 'S22L'] },
      { id: 'samla-45-65', label: 'IKEA SAMLA S45L, S65L', codes: ['S45L', 'S65L'] },
      { id: 'samla-55-130', label: 'IKEA SAMLA S55L, S130L', codes: ['S55L', 'S130L'] },
      { id: 'sterilite-4243-4244', label: 'Sterilite 4243, 4244', codes: ['4243', '4244'] },
      { id: 'sterilite-4246-4248', label: 'Sterilite 4246, 4248', codes: ['4246', '4248'] },
      { id: 'sterilite-4260-4265', label: 'Sterilite 4260, 4265', codes: ['4260', '4265'] },
      { id: 'sterilite-1753-1763', label: 'Sterilite 1753, 1763', codes: ['1753', '1763'] },
      { id: 'sterilite-1755-1757', label: 'Sterilite 1755, 1757', codes: ['1755', '1757'] },
    ]);
    const all = CATALOG.flatMap((l) => l.bins);
    for (const g of LID_GROUPS) expect(new Set(all.filter((b) => b.lid === g.id).map((b) => `${b.w}x${b.d}`)).size).toBe(1);
    expect(all.filter((b) => b.lid).length).toBe(16);
    for (const line of [READYSPACE, AKROBINS]) expect(line.bins.some((b) => b.lid)).toBe(false);
    // the sizes as bin types carry their group
    const types = binTypes(emptyBins());
    expect(types.find((t) => t.id === 'samla-22l')!.lid).toBe('samla-11-22');
    expect('lid' in types.find((t) => t.id === 'samla-5l')!).toBe(false);
  });

  it('the affiliation line names every line there is, the new ones too', () => {
    expect(AFFILIATION).toContain('(ReadySpace, AkroBins, IKEA SAMLA, Sterilite)');
  });

  it.each(CATALOG.map((l) => [l.label, l] as const))('%s: codes and names differ within the line, colours within each of its series, and every size is a real one', (_label, line) => {
    for (const key of ['code', 'name'] as const) expect(new Set(line.bins.map((t) => t[key])).size).toBe(line.bins.length);
    // (a line of several series has more sizes than there are colours)
    expect(new Set(line.bins.map((t) => `${t.series} ${t.color}`)).size).toBe(line.bins.length);
    for (const t of line.bins) {
      for (const n of [t.w, t.d, t.h]) expect(n).toBeGreaterThan(0);
      // the code has to fit a bin badge
      expect(t.code).toMatch(/^[A-Z0-9]{1,6}$/);
      expect(PALETTE.map((c) => c.hex)).toContain(t.color);
    }
  });

  it('looks an entry up by id, with the line it is in', () => {
    expect(catalogEntry('rs-mt')).toMatchObject({ line: { id: 'readyspace' }, bin: { code: 'MT', w: 8.25, d: 10.875, h: 7 } });
    expect(catalogEntry('akro-30239')?.line.label).toBe('AkroBins');
    expect(catalogEntry('bt-xl')).toBeUndefined();
    expect([isCatalogId('rs-xl'), isCatalogId('akro-30270'), isCatalogId('bt-xl'), isCatalogId('')]).toEqual([true, true, false, false]);
  });

  it('says which lines have a code, however it is typed', () => {
    expect(catalogLinesWithCode('xl ').map((l) => l.label)).toEqual(['ReadySpace']);
    expect(catalogLinesWithCode('30250').map((l) => l.label)).toEqual(['AkroBins']);
    expect(catalogLinesWithCode('s22l').map((l) => l.label)).toEqual(['IKEA SAMLA']);
    expect(catalogLinesWithCode('4243').map((l) => l.label)).toEqual(['Sterilite']);
    expect(catalogLinesWithCode('TOTE')).toEqual([]);
    expect(catalogLinesWithCode('')).toEqual([]);
  });

  it('the groups a size can be in: the lines, then Custom bins', () => {
    expect(BIN_GROUPS).toEqual([
      { id: 'readyspace', label: 'ReadySpace' }, { id: 'akrobins', label: 'AkroBins' }, { id: 'samla', label: 'IKEA SAMLA' }, { id: 'sterilite', label: 'Sterilite' },
      { id: 'mine', label: 'Custom bins' },
    ]);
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
  it('with nothing of one’s own, the bin sizes are the catalog: 7 + 12 + 8 + 16, no overlap, nothing owned', () => {
    const types = binTypes(emptyBins());
    expect(types.map((t) => t.group)).toEqual([
      ...Array<string>(7).fill('readyspace'), ...Array<string>(12).fill('akrobins'), ...Array<string>(8).fill('samla'), ...Array<string>(16).fill('sterilite'),
    ]);
    expect(types.map((t) => t.id)).toEqual(CATALOG.flatMap((l) => l.bins.map((b) => b.id)));
    for (const t of types) expect(t).toMatchObject({ overlap: 0, owned: null });
    expect(types[0]).toEqual({ id: 'rs-xl', group: 'readyspace', code: 'XL', name: 'ReadySpace Extra-Large', w: 16.5, d: 14.75, h: 7, overlap: 0, owned: null, color: '#2563eb', frontOpening: true });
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
