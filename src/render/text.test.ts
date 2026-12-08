import { describe, expect, it } from 'vitest';
import { emWidth, fitLabel, truncate } from './text';

const lines = (l: ReturnType<typeof fitLabel>) => l?.map((x) => x.s);

describe('emWidth', () => {
  it('matches Inter for the kinds of label people write', () => {
    // measured in Chromium at weight 650
    expect(emWidth('Docking stations')).toBeCloseTo(8.156, 2);
    expect(emWidth('B-039')).toBeCloseTo(3.08, 2);
  });

  it('errs on the wide side where Inter tightens a pair of letters', () => {
    // "4." and ".7" are kerned: 3.084 em in the browser
    expect(emWidth('14.75″')).toBeGreaterThanOrEqual(3.084);
    expect(emWidth('14.75″')).toBeLessThan(3.084 * 1.03);
  });

  it('assumes anything it does not know is wide, so it is cut rather than spilling out', () => {
    expect(emWidth('日本')).toBeGreaterThanOrEqual(1.6);
    expect(emWidth('é')).toBeGreaterThan(emWidth('e'));
  });
});

describe('truncate', () => {
  it('leaves text that fits alone', () => {
    expect(truncate('Mice', 5)).toBe('Mice');
  });

  it('cuts with an ellipsis, never wider than asked', () => {
    const cut = truncate('Miscellaneous metric fasteners', 5);
    expect(cut).toMatch(/^Misc.*…$/);
    expect(emWidth(cut)).toBeLessThanOrEqual(5);
  });

  it('does not end on a space before the ellipsis', () => {
    expect(truncate('Tape & glue and more', emWidth('Tape & ') + 1.1)).toBe('Tape &…');
  });

  it('is empty when not even one character fits', () => {
    expect(truncate('Mice', 1)).toBe('');
  });
});

describe('fitLabel', () => {
  const fit = { min: 0.7, max: 1.5, ideal: 1.2 };

  it('uses the size asked for when the label fits', () => {
    const l = fitLabel('Mice', null, null, 10, 4, fit)!;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ s: 'Mice', size: 1.2, kind: 'title', dy: 0 });
  });

  it('is no taller than the box, however wide the box is', () => {
    const l = fitLabel('Work laptop', null, null, 13, 0.85, fit)!;
    expect(lines(l)).toEqual(['Work laptop']);
    expect(l[0].size).toBeLessThanOrEqual(0.85 / 1.05);
    expect(l[0].size).toBeGreaterThanOrEqual(0.7);
  });

  it('never goes under the smallest size, and never over the largest', () => {
    expect(fitLabel('Mice', null, null, 10, 4, { min: 0.7, max: 1.5, ideal: 0.3 })![0].size).toBe(0.7);
    expect(fitLabel('Mice', null, null, 10, 4, { min: 0.7, max: 1.5, ideal: 9 })![0].size).toBe(1.5);
  });

  it('shrinks a little to keep a label whole on one line', () => {
    const l = fitLabel('Docking stations', null, null, 8.5, 4, fit)!;
    expect(lines(l)).toEqual(['Docking stations']);
    expect(l[0].size).toBeLessThan(1.2);
    expect(l[0].size * emWidth('Docking stations')).toBeLessThanOrEqual(8.5);
  });

  it('wraps onto two lines rather than shrinking a lot, where the height allows', () => {
    const l = fitLabel('Rechargeable batteries', null, null, 7.4, 4, fit)!;
    expect(lines(l)).toEqual(['Rechargeable', 'batteries']);
    expect(l[0].dy).toBeLessThan(0);
    expect(l[1].dy).toBeGreaterThan(0);
  });

  it('cuts with an ellipsis at the smallest size when nothing else works', () => {
    const l = fitLabel('Miscellaneous metric fasteners', null, null, 3.4, 1, fit)!;
    expect(l).toHaveLength(1);
    expect(l[0].size).toBe(0.7);
    expect(l[0].s).toMatch(/^Mis.*…$/);
    expect(l[0].size * emWidth(l[0].s)).toBeLessThanOrEqual(3.4);
  });

  it('adds the ID under the label when both fit, and keeps every line inside the box', () => {
    const l = fitLabel('Washers', 'B-027', null, 3.6, 2, fit)!;
    expect(l.map((x) => x.kind)).toEqual(['title', 'id']);
    expect(l.every((x) => x.size >= 0.7)).toBe(true);
    for (const x of l) {
      expect(x.size * emWidth(x.s)).toBeLessThanOrEqual(3.6);
      expect(Math.abs(x.dy) + x.size / 2).toBeLessThanOrEqual(1);
    }
  });

  it('gives the ID its line before the label may take a second one', () => {
    const l = fitLabel('Metric screws and bolts', 'B-021', null, 3.6, 2, fit)!;
    expect(l.map((x) => x.kind)).toEqual(['title', 'id']);
    expect(l[0].s.endsWith('…')).toBe(true);
    // without IDs, the same label gets both lines
    expect(lines(fitLabel('Metric screws and bolts', null, null, 3.6, 2, fit))).toEqual(['Metric', 'screws…']);
  });

  it('leaves the ID out when it would not fit beside the label, rather than shrinking it', () => {
    expect(fitLabel('Washers', 'B-027', null, 3.6, 1, fit)!.map((x) => x.kind)).toEqual(['title']);
    expect(fitLabel('M2', 'B-021', null, 1.8, 3, fit)!.map((x) => x.kind)).toEqual(['title']);
  });

  it('adds a third line only where there is still room', () => {
    expect(fitLabel('Network gear', 'B-004', 'Switch', 15, 5, fit)!.map((x) => x.s)).toEqual(['Network gear', 'B-004', 'Switch']);
    expect(fitLabel('Network gear', 'B-004', 'Switch', 15, 2.6, fit)!.map((x) => x.s)).toEqual(['Network gear', 'B-004']);
  });

  it('says nothing can be written when not even one line of the smallest size fits', () => {
    expect(fitLabel('Work laptop', 'I-003', null, 13, 0.6, fit)).toBeNull();
    expect(fitLabel('Work laptop', null, null, 0.5, 5, fit)).toBeNull();
    expect(fitLabel('', null, null, 10, 5, fit)).toBeNull();
  });
});
