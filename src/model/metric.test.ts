/** What the model says and writes when the unit shown is centimetres. The numbers it stores stay inches throughout. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import readme from '../../README.md?raw';
import { ALL_GROUPS, buildBackup, readImportFile, type Preferences } from './backup';
import { emptyBins } from './bins';
import { AFFILIATION, CATALOG } from './catalog';
import { exportCSV, exportText } from './io';
import { addBin, addItem, newItem } from './ops';
import { presetLabel, SHELVING_PRESETS } from './presets';
import { validateLayout } from './rules';
import { binProblems, blankDraft, buildRoom, shelvingProblems, type RoomDraft } from './setup';
import { bare } from './sized';
import { testRoom } from './testing';
import { parseLength, setUnits } from './units';

const cm = (n: number) => n / 2.54;

beforeEach(() => setUnits('cm'));
afterEach(() => setUnits('in'));

describe('the setup, in centimetres', () => {
  const draft: RoomDraft = { ...blankDraft(), w: cm(120), d: cm(60), clearH: cm(40), tierH: [cm(40), cm(40), cm(40)], topH: cm(50) };

  it('has round limits of its own, and says them in centimetres', () => {
    expect(shelvingProblems(draft)).toEqual({});
    // exactly at the limit is fine, as typed: 600 cm is 600 / 2.54 in
    expect(shelvingProblems({ ...draft, w: parseLength('600')!, d: parseLength('240')!, clearH: parseLength('300')!, topH: parseLength('300')! })).toEqual({});
    expect(shelvingProblems({ ...draft, w: cm(600.1) })).toEqual({ w: 'At most 600 cm' });
    expect(shelvingProblems({ ...draft, d: cm(250), clearH: cm(301), topH: cm(1000) })).toEqual({ d: 'At most 240 cm', clearH: 'At most 300 cm', topH: 'At most 300 cm' });
    // the same draft, read in inches, has the inch limits
    setUnits('in');
    expect(shelvingProblems({ ...draft, w: 241 })).toEqual({ w: 'At most 240″' });
  });

  it('makes a room that snaps to half a centimetre, with every size stored in inches exactly as typed', () => {
    const made = buildRoom('Keller', draft);
    expect(made.settings.snap).toBe(0.5 / 2.54);
    expect(made.units[0].shelves.map((s) => [s.w, s.d, s.h])).toEqual([[cm(120), cm(60), cm(50)], [cm(120), cm(60), cm(40)], [cm(120), cm(60), cm(40)], [cm(120), cm(60), cm(40)]]);
    setUnits('in');
    expect(buildRoom('Garage', draft).settings.snap).toBe(0.25);
  });

  it('names a taken code with the size in centimetres', () => {
    const mine = [{ id: 'a', code: 'BOX', name: 'Box', w: cm(42), d: cm(30), h: cm(20), overlap: 0, color: '#475569' }];
    const row = { ...mine[0], id: 'b', w: cm(50) };
    expect(binProblems([row], mine).get('b')?.code).toBe('You already have a BOX (42 × 30 × 20 cm). Give this one another code.');
  });

  it('presets keep their names and add the size in whole centimetres', () => {
    const wire = SHELVING_PRESETS.find((p) => p.id === 'wire-48x24')!;
    expect(presetLabel(wire, 'cm')).toBe('Wire shelving 48 × 24 in (122 × 61 cm)');
    expect(presetLabel(wire, 'in')).toBe('Wire shelving 48 × 24');
    expect(SHELVING_PRESETS.map((p) => presetLabel(p, 'cm')).every((s) => / in \(\d+ × \d+ cm\)$/.test(s))).toBe(true);
  });
});

function room() {
  let l = testRoom('Keller');
  const tier = l.units[0].shelves[1].id;
  l = addBin(l, 'bt-xl', tier).layout;
  l = addItem(l, newItem({ label: 'Monitor', w: 24, d: 8, h: 16 }), tier).layout;
  return { l, tier };
}


describe('messages and exports, in centimetres', () => {
  it('a refusal gives its sizes in centimetres', () => {
    const { l, tier } = room();
    const r = addItem(l, newItem({ label: 'Door', w: 30, d: 2, h: 80 }), tier);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('Too tall: "Door" is 203.2 cm tall, this shelf allows 43.2 cm.');
    expect(r.reason).not.toMatch(/"\d|\d"|″/);
  });

  it('problems are worded in the unit in force when they are worked out', () => {
    const { l } = room();
    const short = { ...l, units: l.units.map((u) => ({ ...u, shelves: u.shelves.map((s) => ({ ...s, d: 5 })) })) };
    const said = validateLayout(short).map((p) => p.message).join('\n');
    expect(said).toContain('37.5 cm deep');
    expect(said).not.toMatch(/\d"|″/);
    setUnits('in');
    expect(validateLayout(short).map((p) => p.message).join('\n')).toContain('14.75" deep');
  });

  it('the text export says it is in centimetres, and is', () => {
    const { l } = room();
    const text = exportText(l);
    expect(text).toContain('All sizes in centimetres.');
    expect(text).toContain('177.8 W × 55.9 D × 43.2 clear');
    expect(text).toContain('XL stack × 1  (41.9 W × 37.5 D, 17.8 tall)');
    expect(text).toContain('Custom item "Monitor"  61 W × 20.3 D × 40.6 H');
    expect(text).toMatch(/free width: \d+(\.\d)? cm \(largest space \d+(\.\d)? cm\)/);
    expect(text).not.toMatch(/\d"|″|inches/);
    setUnits('in');
    expect(exportText(l)).toContain('All sizes in inches.');
  });

  it('the CSV names the unit in its headings and gives centimetres to a tenth; in inches it gives the stored numbers', () => {
    const { l } = room();
    const [head, first] = exportCSV(l).replace('﻿', '').split('\r\n');
    expect(head).toContain('Width (cm),Depth (cm),Height (cm),From left (cm),Turned,From front (cm)');
    expect(first.endsWith(',41.9,37.5,17.8,0,,0')).toBe(true);
    setUnits('in');
    const [inHead, inFirst] = exportCSV(l).replace('﻿', '').split('\r\n');
    expect(inHead).toContain('Width (in),Depth (in),Height (in),From left (in),Turned,From front (in)');
    expect(inFirst.endsWith(',16.5,14.75,7,0,,0')).toBe(true);
  });

  it('showing a layout in centimetres writes nothing to it', () => {
    const { l } = room();
    const before = JSON.stringify(bare(l));
    exportText(l);
    exportCSV(l);
    validateLayout(l);
    setUnits('in');
    setUnits('cm');
    expect(JSON.stringify(bare(l))).toBe(before);
  });
});

const store = () => {
  const l = bare(testRoom('Keller'));
  return { activeId: l.id, layouts: [l] };
};
const prefs = (extra: Partial<Preferences> = {}): Preferences => ({ theme: 'system', view: { shelfId: null, depth: false }, add: ALL_GROUPS, ...extra });
const read = (file: object) => {
  const got = readImportFile(JSON.stringify(file));
  if (got.kind !== 'backup') throw new Error('not a backup');
  return got.backup;
};


describe('the unit in a full backup', () => {
  it('is kept and read back; the lengths in the file are inches either way', () => {
    const file = buildBackup(store(), emptyBins(), [], prefs({ units: 'cm' }));
    expect(file.preferences.units).toBe('cm');
    expect(file.layouts[0].units[0].shelves[0].w).toBe(70);
    expect(read(file).preferences?.units).toBe('cm');
    expect(read(buildBackup(store(), emptyBins(), [], prefs({ units: 'in' }))).preferences?.units).toBe('in');
  });

  it('a file without one, or with something else there, names no unit: the choice in force stays', () => {
    const old = buildBackup(store(), emptyBins(), [], prefs());
    expect('units' in read(old).preferences!).toBe(false);
    const odd = { ...old, preferences: { ...old.preferences, units: 'furlongs' } };
    expect('units' in read(odd).preferences!).toBe(false);
  });
});

describe('the affiliation line', () => {
  it('names every line of the catalog, and claims nothing about who owns a name', () => {
    for (const line of CATALOG) expect(AFFILIATION).toContain(line.label);
    expect(AFFILIATION).toBe(
      'ShelfVis is an independent tool, not affiliated with or endorsed by any of the makers named in it. Brand and product names (ReadySpace, AkroBins, IKEA SAMLA, Sterilite) belong to their owners. Sizes come from the makers’ published specifications; measure before you buy.',
    );
    expect(AFFILIATION).not.toMatch(/trademark|registered|®|™|Akro-Mils/i);
  });
  it('is in the README word for word', () => {
    expect(readme).toContain(AFFILIATION);
  });
});
