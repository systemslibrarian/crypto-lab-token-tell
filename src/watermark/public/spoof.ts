/**
 * The forgery the symmetric scheme cannot refuse.
 *
 * SynthID-Text's detector and its generator run on one secret: the key list that seeds
 * the g-values. Whoever can run the detector therefore holds everything needed to choose
 * words the detector will score as marked — with no language model anywhere.
 *
 * This is the crudest such forger, on purpose: at each position it takes, from a fixed
 * word list, the word whose g-values under the key sum highest (the first such word on a
 * tie). Nothing is sampled. The detector it fools is the lab's own, unchanged, with the
 * lab's own keys.
 */

import { accumulateHash, accumulateStep } from '../hash.ts';
import type { GValueConstruction } from '../constructions.ts';
import type { WatermarkParams } from '../params.ts';

export function keyHolderSpoof(
  prompt: readonly number[],
  vocabulary: readonly number[],
  length: number,
  params: WatermarkParams,
  construction: GValueConstruction,
): number[] {
  const context = params.ngramLen - 1;
  if (prompt.length < context) {
    throw new Error(`The spoof needs at least ${context} prompt tokens of context.`);
  }
  const seed = construction.chainSeed(params.keys);
  const tokens = [...prompt];
  while (tokens.length < prompt.length + length) {
    const contextHash = accumulateHash(seed, tokens.slice(tokens.length - context));
    let best = vocabulary[0];
    let bestSum = -1;
    for (const candidate of vocabulary) {
      const candidateHash = accumulateStep(contextHash, candidate);
      let sum = 0;
      for (const key of params.keys) sum += construction.gValue(candidateHash, key);
      if (sum > bestSum) { bestSum = sum; best = candidate; }
    }
    tokens.push(best);
  }
  return tokens;
}
