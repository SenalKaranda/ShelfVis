import { describe, expect, it } from 'vitest';
import { matchesTerms, searchTerms } from './find';

describe('the search over ADD and CUSTOM', () => {
  it('reads a size however it is typed', () => {
    expect(searchTerms('11 x 5.5')).toEqual(['11×5.5']);
    expect(searchTerms('11X5.5x5')).toEqual(['11×5.5×5']);
    expect(searchTerms('11*5')).toEqual(['11×5']);
    // half typed
    expect(searchTerms('11x')).toEqual(['11×']);
    expect(searchTerms('11 x ')).toEqual(['11×']);
    expect(searchTerms('11" × 5.5"')).toEqual(['11×5.5']);
    expect(searchTerms('28cm x 14 cm')).toEqual(['28×14']);
    expect(searchTerms('11 in')).toEqual(['11']);
  });

  it('leaves words alone: an x in a name is not a ×, "in" in a word is not inches', () => {
    expect(searchTerms('  Box  XL ')).toEqual(['box', 'xl']);
    expect(searchTerms('30110')).toEqual(['30110']);
    expect(searchTerms('bin 2 inside')).toEqual(['bin', '2', 'inside']);
  });

  it('finds by code, by name and by size, every word somewhere', () => {
    const said = ['30230', 'AkroBin 30230', 'AkroBins', '10.875×5.5×5'];
    expect(matchesTerms(searchTerms('3023'), said)).toBe(true);
    expect(matchesTerms(searchTerms('akro'), said)).toBe(true);
    expect(matchesTerms(searchTerms('5.5 x 5'), said)).toBe(true);
    expect(matchesTerms(searchTerms('akro 5.5x5'), said)).toBe(true);
    expect(matchesTerms(searchTerms('akro samla'), said)).toBe(false);
    expect(matchesTerms(searchTerms('6x5'), said)).toBe(false);
  });

  it('nothing typed finds everything', () => {
    expect(matchesTerms(searchTerms('   '), ['XL'])).toBe(true);
  });
});
