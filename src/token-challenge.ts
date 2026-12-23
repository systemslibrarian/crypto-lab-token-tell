import type { StudentGame, StudentQuery, WireValue } from 'crypto-lab-hidden-bit/experiments';

import nullCorpus from './data/pinned/null-corpus.json';
import { defaultConstruction, watermarkParams } from './lab-config.ts';
import { scoreTokens } from './watermark/score.ts';
import type { ScoreResult } from './watermark/score.ts';

export type Bit = 0 | 1;

export interface TokenChallengeFixture {
  readonly bit: Bit;
  readonly index: number;
}

export interface TokenChallengePlatform {
  randomBytes(length: number): Uint8Array;
}

export type TokenChallengeScorer = (
  tokenIds: readonly number[],
  params: typeof watermarkParams,
  construction: typeof defaultConstruction,
  eosTokenId: number | null,
) => ScoreResult;

interface LengthStats {
  readonly threshold_fpr_1_percent: number;
  readonly null_scores: readonly number[];
  readonly watermarked_scores_corpus: readonly number[];
}

interface CorpusData {
  readonly corpus_token_ids: readonly (readonly number[])[];
  readonly watermarked_corpus_token_ids: readonly (readonly number[])[];
  readonly by_length: Readonly<Record<string, LengthStats>>;
}

const corpus = nullCorpus as CorpusData;
const stats = corpus.by_length['320'];
if (!stats) throw new Error('The pinned 320-token Challenge corpus is unavailable.');

export const TOKEN_COUNT = 320;
export const SAMPLE_COUNT_PER_CLASS = 48;
export const DETECTOR_THRESHOLD = stats.threshold_fpr_1_percent;
const GPT2_EOS = 50256;
const CLASS_NAMES = ['unmarked', 'watermarked'] as const;
const SCORE_TOLERANCE = 1e-12;

const webPlatform: TokenChallengePlatform = {
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
};

function freshByte(platform: TokenChallengePlatform): number {
  const value = platform.randomBytes(1);
  if (!(value instanceof Uint8Array) || value.length !== 1) {
    throw new Error('Random source returned an invalid byte sample.');
  }
  return value[0]!;
}

function freshBit(platform: TokenChallengePlatform): Bit {
  return (freshByte(platform) & 1) as Bit;
}

/** Rejection sampling avoids the modulo bias that 256 mod 48 would introduce. */
function freshIndex(platform: TokenChallengePlatform): number {
  let value = freshByte(platform);
  while (value >= 240) value = freshByte(platform);
  return value % SAMPLE_COUNT_PER_CLASS;
}

function checkedFixture(fixture: TokenChallengeFixture): TokenChallengeFixture {
  if (fixture.bit !== 0 && fixture.bit !== 1) {
    throw new TypeError('Challenge bit must be zero or one.');
  }
  if (!Number.isInteger(fixture.index) || fixture.index < 0 || fixture.index >= SAMPLE_COUNT_PER_CLASS) {
    throw new TypeError('Challenge sample index is outside the pinned corpus.');
  }
  return { bit: fixture.bit, index: fixture.index };
}

/** sample() and sample(None) arrive as [] and null; both mean "no argument". */
function noArgument(raw: unknown): boolean {
  return raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0);
}

function sampleFor(
  bit: Bit,
  index: number,
  scorer: TokenChallengeScorer,
): { score: number; scoredPositions: number } {
  const ids = (bit === 0 ? corpus.corpus_token_ids : corpus.watermarked_corpus_token_ids)[index];
  const pinned = bit === 0 ? stats.null_scores : stats.watermarked_scores_corpus;
  if (!ids || ids.length !== TOKEN_COUNT || pinned.length !== SAMPLE_COUNT_PER_CLASS) {
    throw new Error('The pinned Challenge sample is incomplete.');
  }
  const measured = scorer(ids, watermarkParams, defaultConstruction, GPT2_EOS);
  // The committed distributions are sorted for percentile use, so their positions do not
  // correspond to the corpus order. Membership, rather than array index, binds the live
  // score to the pinned distribution without changing the class sampling.
  if (measured.score === null || !pinned.some((value) => Math.abs(measured.score! - value) <= SCORE_TOLERANCE)) {
    throw new Error('The Challenge score disagrees with the pinned corpus.');
  }
  return { score: measured.score, scoredPositions: measured.scoredPositions };
}

export function thresholdGuess(score: number): Bit {
  return score >= DETECTOR_THRESHOLD ? 1 : 0;
}

export function createTokenChallenge(
  fixture?: TokenChallengeFixture,
  platform: TokenChallengePlatform = webPlatform,
  scorer: TokenChallengeScorer = scoreTokens,
): StudentGame<Bit> {
  const chosen = fixture ? checkedFixture(fixture) : { bit: freshBit(platform), index: freshIndex(platform) };
  const sample = sampleFor(chosen.bit, chosen.index, scorer);
  const transcript: StudentQuery[] = [];
  let calls = 0;
  let closed = false;
  let failure: Error | undefined;

  const fail = (cause: unknown): never => {
    failure ??= cause instanceof Error ? cause : new Error('The oracle failed.');
    throw failure;
  };
  const checkOpen = (): void => {
    if (failure) throw failure;
    if (closed) throw new Error('This game is already closed.');
  };
  const parseResult = (raw: unknown): Bit => {
    checkOpen();
    if (raw !== 0 && raw !== 1) return fail(new TypeError('Return exactly integer 0 or 1.'));
    return raw;
  };

  return {
    oracles: Object.freeze({
      sample: async (raw: unknown): Promise<WireValue> => {
        checkOpen();
        if (!noArgument(raw)) return fail(new TypeError('sample takes no argument.'));
        if (calls >= 1) return fail(new RangeError('sample may be called once.'));
        calls += 1;
        transcript.push({
          method: 'sample',
          input: 'none',
          output: 'detector score, threshold, token count and edit preset',
        });
        // The scored-position count is deliberately not returned. Many watermarked passages
        // in this corpus repeat the same few tokens, so repeated-context masking leaves them
        // with very few scored positions. That count alone separates the two classes about
        // as well as the threshold rule does, without the score and without the key.
        return {
          score: sample.score,
          threshold: DETECTOR_THRESHOLD,
          token_count: TOKEN_COUNT,
          edit_preset: 'none',
        };
      },
    }),
    parseResult,
    finish: (answer: Bit) => {
      const guess = parseResult(answer);
      closed = true;
      const won = guess === chosen.bit;
      return {
        won,
        title: won ? 'Correct text class' : 'Incorrect text class',
        detail: `You answered ${guess}. This game used class ${chosen.bit} (${CLASS_NAMES[chosen.bit]}).`,
        queries: transcript.map((entry) => ({ ...entry })),
        distinguishing: { bit: chosen.bit, guess },
        record: {
          construction: defaultConstruction.id,
          editPreset: 'none',
          tokenCount: TOKEN_COUNT,
          scoredPositions: sample.scoredPositions,
          calls,
        },
      };
    },
    dispose: () => { closed = true; },
  };
}

export function pinnedChallengeRates(): { thresholdWins: number; total: number; constantWins: number } {
  let thresholdWins = 0;
  let constantWins = 0;
  for (const bit of [0, 1] as const) {
    const scores = bit === 0 ? stats.null_scores : stats.watermarked_scores_corpus;
    for (const score of scores) {
      thresholdWins += Number(thresholdGuess(score) === bit);
      constantWins += Number(bit === 0);
    }
  }
  return { thresholdWins, constantWins, total: SAMPLE_COUNT_PER_CLASS * 2 };
}
