import { describe, expect, it } from 'vitest';
import { SHELVING_PRESETS } from './presets';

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
