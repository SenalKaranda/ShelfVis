import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultSnap, fmt, fromUnits, getUnits, len, lenText, localeUnits, parseLength, parseUnits, readLength, rulerSteps, setUnits, sizes, snapSteps, subscribeUnits, unitSymbol,
  unitWord, type Units,
} from './units';

afterEach(() => setUnits('in'));

describe('typing a length in inch mode', () => {
  it.each([
    ['14.75', 14.75], ['14 3/4', 14.75], ['14-3/4', 14.75], ['14¾', 14.75], ['3/4', 0.75], ['14 3/4"', 14.75],
    ['14 3/4 in', 14.75], ['5 3/8', 5.375], ["1' 2", 14], ['2ft', 24], ["1'6\"", 18], ['.5', 0.5], ['17', 17], ['4⅛', 4.125], ['14,75', 14.75], ['17″', 17],
  ])('%s → %s', (s, v) => expect(parseLength(s, 'in')).toBe(v));
  it.each(['', 'abc', '3/0', '1/2/3', '-', 'cm', 'mm', '1.2.3', '1,2,3'])('rejects %j', (s) => expect(parseLength(s, 'in')).toBeNull());
  it('a metric unit that is written wins over the mode', () => {
    expect(parseLength('42 cm', 'in')).toBe(42 / 2.54);
    expect(parseLength('42cm', 'in')).toBe(42 / 2.54);
    expect(parseLength('420 mm', 'in')).toBe(42 / 2.54);
    expect(parseLength('37,5 CM', 'in')).toBe(37.5 / 2.54);
  });
});

describe('typing a length in centimetre mode', () => {
  it('a bare number is centimetres, kept exactly: nothing is rounded on the way in', () => {
    expect(parseLength('42', 'cm')).toBe(42 / 2.54);
    expect(parseLength('41.9', 'cm')).toBe(41.9 / 2.54);
    expect(parseLength('41,9', 'cm')).toBe(41.9 / 2.54);
    expect(parseLength('2.54', 'cm')).toBe(1);
    expect(parseLength('37 1/2', 'cm')).toBe(37.5 / 2.54);
  });
  it('millimetres and centimetres that are written mean the same thing in either mode', () => {
    for (const mode of ['in', 'cm'] as Units[]) {
      expect(parseLength('425 mm', mode)).toBe(42.5 / 2.54);
      expect(parseLength('42.5 cm', mode)).toBe(42.5 / 2.54);
    }
  });
  it.each([['14 3/4 in', 14.75], ['14 3/4"', 14.75], ['17″', 17], ['2ft', 24], ["1' 2", 14], ['3 inches', 3]])('inches that are written stay inches: %s → %s', (s, v) =>
    expect(parseLength(s, 'cm')).toBe(v));
  it.each(['', 'abc', '3/0', '-', 'cm'])('rejects %j', (s) => expect(parseLength(s, 'cm')).toBeNull());
  it('uses the unit in force when none is given', () => {
    expect(parseLength('10')).toBe(10);
    setUnits('cm');
    expect(parseLength('10')).toBe(10 / 2.54);
  });
});

describe('showing a length', () => {
  it('inches: up to three decimals; centimetres: at most one, and no trailing .0', () => {
    expect(fmt(14.75, 'in')).toBe('14.75');
    expect(fmt(17, 'in')).toBe('17');
    expect(fmt(4.3307086, 'in')).toBe('4.331');
    expect(fmt(16.5, 'cm')).toBe('41.9');
    expect(fmt(42 / 2.54, 'cm')).toBe('42');
    expect(fmt(18, 'cm')).toBe('45.7');
    expect(fmt(11, 'cm')).toBe('27.9');
    expect(fmt(240, 'cm')).toBe('609.6');
    expect(fmt(0, 'cm')).toBe('0');
    expect(fmt(NaN, 'cm')).toBe('?');
  });
  it('with its unit: ″ or cm on screen, " or cm in plain text', () => {
    expect([len(14.75, 'in'), lenText(14.75, 'in')]).toEqual(['14.75″', '14.75"']);
    expect([len(16.5, 'cm'), lenText(16.5, 'cm')]).toEqual(['41.9 cm', '41.9 cm']);
    expect(sizes([16.5, 18, 11], '×', 'cm')).toBe('41.9×45.7×27.9');
    expect(sizes([16.5, 14.75, 7], ' × ', 'in')).toBe('16.5 × 14.75 × 7');
    expect([unitSymbol('in'), unitWord('in'), unitSymbol('cm'), unitWord('cm')]).toEqual(['in', 'inches', 'cm', 'centimetres']);
  });
  it('follows the unit in force, and tells whoever is listening when it changes', () => {
    let told = 0;
    const stop = subscribeUnits(() => told++);
    expect([getUnits(), len(16.5)]).toEqual(['in', '16.5″']);
    setUnits('cm');
    expect([getUnits(), len(16.5), unitWord()]).toEqual(['cm', '41.9 cm', 'centimetres']);
    setUnits('cm');
    expect(told).toBe(1);
    stop();
    setUnits('in');
    expect(told).toBe(1);
  });
});

describe('nothing drifts', () => {
  it('every centimetre size to a tenth, up to 7 m, is stored as cm / 2.54 and reads as typed', () => {
    for (let tenths = 1; tenths <= 7000; tenths++) {
      const typed = String(tenths / 10);
      const stored = parseLength(typed, 'cm')!;
      expect(stored).toBe(tenths / 10 / 2.54);
      expect(fmt(stored, 'cm')).toBe(typed);
      // typed again as it reads, it is the same number: an edit that changes nothing changes nothing
      expect(parseLength(fmt(stored, 'cm'), 'cm')).toBe(stored);
    }
  });
  it('every inch size to a sixteenth reads as typed', () => {
    for (let n = 1; n <= 16 * 240; n++) expect(parseLength(fmt(n / 16, 'in'), 'in')).toBe(Math.round((n / 16) * 1000) / 1000);
  });
  it('a field left as it is shown keeps the stored value, however coarsely it is shown', () => {
    // 16.5 in reads 41.9 in centimetres, and 41.9 cm is not 16.5 in
    expect(fmt(16.5, 'cm')).toBe('41.9');
    expect(parseLength('41.9', 'cm')).not.toBe(16.5);
    expect(readLength('41.9', 16.5, 'cm')).toBe(16.5);
    expect(readLength(' 41.9 ', 16.5, 'cm')).toBe(16.5);
    // 11 cm reads 4.331 in inches
    const eleven = 11 / 2.54;
    expect(readLength(fmt(eleven, 'in'), eleven, 'in')).toBe(eleven);
    // anything else that is typed is what was typed
    expect(readLength('42', 16.5, 'cm')).toBe(42 / 2.54);
    expect(readLength('41.90', 16.5, 'cm')).toBe(41.9 / 2.54);
    expect(readLength('41.9', null, 'cm')).toBe(41.9 / 2.54);
    expect(readLength('x', 16.5, 'cm')).toBeNull();
  });
  it('switching back and forth and leaving every field as it is, a thousand times over, changes no stored number', () => {
    const start = [16.5, 14.75, 7, 4.125, 5.375, 10.875, 42 / 2.54, 0.1 / 2.54, 1 / 3, 70, 0.0625];
    let values = [...start];
    for (let i = 0; i < 1000; i++) {
      const mode: Units = i % 2 ? 'in' : 'cm';
      // every field is drawn in this unit, focused, and left
      values = values.map((v) => readLength(fmt(v, mode), v, mode)!);
    }
    expect(values).toEqual(start);
  });
  it('a size typed in one unit, then edited in the other and put back, is the first number again', () => {
    let v = parseLength('42', 'cm')!;
    expect(fmt(v, 'in')).toBe('16.535');
    v = readLength('16.535', v, 'in')!; // looked at in inches: untouched
    expect(v).toBe(42 / 2.54);
    v = readLength('17', v, 'in')!; // changed in inches
    expect(v).toBe(17);
    expect(fmt(v, 'cm')).toBe('43.2');
    v = readLength('42', v, 'cm')!; // and typed in centimetres again
    expect(v).toBe(42 / 2.54);
    expect(fmt(v, 'cm')).toBe('42');
  });
});

describe('the unit a first visit starts in', () => {
  it.each([
    [['en-US'], 'in'], [['en-US', 'es'], 'in'], [['es-US'], 'in'], [['en-LR'], 'in'], [['my-MM'], 'in'], [['en'], 'in'], [['my'], 'in'],
    [['en-GB', 'en-US'], 'cm'], [['en-CA'], 'cm'], [['de-DE'], 'cm'], [['de'], 'cm'], [['fr'], 'cm'], [['pt-BR'], 'cm'], [['zh-Hans-CN'], 'cm'], [['en-AU'], 'cm'],
    [[], 'cm'], [['not a tag!', 'en-US'], 'in'],
  ] as Array<[string[], Units]>)('%j → %s', (languages, units) => expect(localeUnits(languages)).toBe(units));
  it('a saved choice is read back; anything else is no choice', () => {
    expect([parseUnits('in'), parseUnits('cm')]).toEqual(['in', 'cm']);
    for (const v of [undefined, null, 'mm', 'CM', 1, {}]) expect(parseUnits(v)).toBeUndefined();
  });
});

describe('steps in the unit shown', () => {
  it('snapping offers round steps of that unit, stored in inches', () => {
    expect(snapSteps('in')).toEqual([0.125, 0.25, 0.5, 1]);
    expect(snapSteps('cm')).toEqual([0.5 / 2.54, 1 / 2.54, 2 / 2.54]);
    expect(snapSteps('cm').map((s) => len(s, 'cm'))).toEqual(['0.5 cm', '1 cm', '2 cm']);
    expect([defaultSnap('in'), defaultSnap('cm')]).toEqual([0.25, 0.5 / 2.54]);
    expect([fromUnits(1, 'in'), fromUnits(1, 'cm')]).toEqual([1, 1 / 2.54]);
  });
  it('the ruler: inches keep tens and single inches; centimetres take the smallest readable step for the room there is', () => {
    expect(rulerSteps(3, 'in')).toEqual({ label: 10, tick: 1 });
    expect(rulerSteps(40, 'in')).toEqual({ label: 10, tick: 1 });
    // px per cm → the step between numbers, and between marks
    expect(rulerSteps(60, 'cm')).toEqual({ label: 1, tick: 1 });
    expect(rulerSteps(30, 'cm')).toEqual({ label: 2, tick: 1 });
    expect(rulerSteps(12, 'cm')).toEqual({ label: 5, tick: 1 });
    expect(rulerSteps(6, 'cm')).toEqual({ label: 10, tick: 1 });
    expect(rulerSteps(3, 'cm')).toEqual({ label: 25, tick: 5 });
    expect(rulerSteps(1.5, 'cm')).toEqual({ label: 50, tick: 5 });
    expect(rulerSteps(0.6, 'cm')).toEqual({ label: 100, tick: 10 });
  });
});
