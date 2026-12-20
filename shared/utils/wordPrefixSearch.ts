/**
 * Filter and rank items with word-prefix matching. Every word in the query
 * must match the start of a term. Exact word matches rank above prefix
 * matches, items with the same score keep their order, and an empty query
 * matches everything.
 *
 * @param items the items to search.
 * @param query the user's query.
 * @param getTerms returns the lowercase terms for an item.
 * @returns the matching items, best match first.
 */
export function wordPrefixSearch<T>(
  items: T[],
  query: string,
  getTerms: (item: T) => Iterable<string>
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results: { item: T; score: number }[] = [];

  for (const item of items) {
    const score = scoreMatch(words, getTerms(item));
    if (score !== undefined) {
      results.push({ item, score });
    }
  }
  return results.sort((a, b) => a.score - b.score).map(({ item }) => item);
}

function scoreMatch(
  words: string[],
  terms: Iterable<string>
): number | undefined {
  let score = 0;
  for (const word of words) {
    let wordScore: number | undefined;
    for (const term of terms) {
      if (term === word) {
        wordScore = 0;
        break;
      }
      if (term.startsWith(word)) {
        wordScore = 1;
      }
    }
    if (wordScore === undefined) {
      return undefined;
    }
    score += wordScore;
  }
  return score;
}
