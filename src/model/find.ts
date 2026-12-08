/**
 * The search box over ADD and CUSTOM: which bin sizes and saved items a few typed words find.
 * Every word must be found in what is known about the size: its code, its name (and line or
 * series), or its size as it is shown, in the unit in use ("11×5.5×5", so "11x5" finds it).
 */

/**
 * The words of what was typed, made comparable: lower case, a size typed with x or * or spaces
 * ("11 x 5.5", or "11x" on the way to it) joined with ×, and the unit after a number (11", 28cm, 11 in) dropped.
 */
export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/(\d)\s*(?:"|”|″|in\b|cm\b)/g, '$1')
    .replace(/(\d)\s*[x×*]\s*(?=[\d.]|$)/g, '$1×')
    .split(/\s+/)
    .filter(Boolean);
}

/** Whether every word is somewhere in one of the things said about a size. No words: everything matches. */
export function matchesTerms(terms: ReadonlyArray<string>, said: ReadonlyArray<string | null | undefined>): boolean {
  if (terms.length === 0) return true;
  const hay = said.filter(Boolean).join('\n').toLowerCase();
  return terms.every((t) => hay.includes(t));
}
