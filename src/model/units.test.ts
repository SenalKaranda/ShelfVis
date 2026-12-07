import { describe, expect, it } from 'vitest';
import { parseInches } from './units';

describe('parseInches', () => {
  it.each([
    ['14.75', 14.75], ['14 3/4', 14.75], ['14-3/4', 14.75], ['14¾', 14.75], ['3/4', 0.75], ['14 3/4"', 14.75],
    ['14 3/4 in', 14.75], ['5 3/8', 5.375], ["1' 2", 14], ['2ft', 24], ["1'6\"", 18], ['.5', 0.5], ['17', 17], ['4⅛', 4.125],
  ])('%s → %s', (s, v) => expect(parseInches(s)).toBe(v));
  it.each(['', 'abc', '3/0', '1/2/3', '-'])('rejects %j', (s) => expect(parseInches(s)).toBeNull());
});
