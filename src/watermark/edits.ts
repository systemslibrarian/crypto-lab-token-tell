/**
 * The three live edits Act IV sweeps, lifted out of the panel so Act IX can run the SAME
 * edits against a different detector rather than a look-alike copy of them.
 *
 * Nothing here is new behaviour. The generator, the seeds, the strengths, the repeat count
 * and the order in which random numbers are consumed are exactly those Act IV has always
 * used, so Act IV's sweep is byte-for-byte the sweep it was before the move — which the
 * unit suite pins by recomputing Act IV's seeds independently.
 */

/** Edit strengths, as the fraction of tokens an attack touches. */
export const STRENGTHS = [0.01, 0.05, 0.1, 0.25, 0.5] as const;

/** Repeats of each random attack at each strength. */
export const REPEATS = 5;

/** xorshift32, seeded; zero is mapped to one because zero is a fixed point. */
export function makeRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
}

/** Keep the first (1 - strength) of the tokens. Deterministic, so one run per strength. */
export function truncate(tokens: readonly number[], strength: number): number[] {
  const kept = Math.max(0, Math.round(tokens.length * (1 - strength)));
  return tokens.slice(0, kept);
}

/** Delete each token independently with probability `strength`. */
export function deleteTokens(tokens: readonly number[], strength: number, repeat: number): number[] {
  const random = makeRandom(1000 + Math.round(strength * 1000) * 17 + repeat);
  return tokens.filter(() => random() >= strength);
}

/**
 * Replace each token with probability `strength` by a token drawn from the text's own
 * vocabulary, so the register stays put and only the sequence changes. A substitute can
 * be the token it replaces.
 */
export function replaceTokens(tokens: readonly number[], strength: number, repeat: number): number[] {
  const vocabulary = Array.from(new Set(tokens));
  const random = makeRandom(5000 + Math.round(strength * 1000) * 31 + repeat);
  return tokens.map((tokenId) =>
    random() < strength
      ? vocabulary[Math.floor(random() * vocabulary.length)]
      : tokenId);
}
