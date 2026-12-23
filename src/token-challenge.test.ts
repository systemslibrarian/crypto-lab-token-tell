import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  createTokenChallenge,
  DETECTOR_THRESHOLD,
  pinnedChallengeRates,
  SAMPLE_COUNT_PER_CLASS,
  thresholdGuess,
  type Bit,
  type TokenChallengePlatform,
} from './token-challenge.ts';

const fixture = (bit: Bit, index = 0) => ({ bit, index });

describe('Token Tell Challenge contract', () => {
  it('independently derives the exact paired-corpus outcomes', async () => {
    const rates = pinnedChallengeRates();
    expect(rates).toEqual({ thresholdWins: 88, constantWins: 48, total: 96 });
    expect(rates.thresholdWins / rates.total).toBe(11 / 12);
    expect(2 * rates.thresholdWins / rates.total - 1).toBeCloseTo(5 / 6, 14);
    expect(rates.constantWins / rates.total).toBe(1 / 2);

    let measured = 0;
    for (const bit of [0, 1] as const) {
      for (let index = 0; index < SAMPLE_COUNT_PER_CLASS; index += 1) {
        const game = createTokenChallenge(fixture(bit, index));
        const sample = await game.oracles.sample(null) as Record<string, number | string>;
        const guess = (sample.score as number) >= (sample.threshold as number) ? 1 : 0;
        measured += Number((await game.finish(guess)).won);
      }
    }
    expect(measured).toBe(88);
    // Scoring all 96 passages takes several seconds on a busy machine.
  }, 60_000);

  it('returns only the public no-edit score contract and independent records', async () => {
    const game = createTokenChallenge(fixture(1, 47));
    const sample = await game.oracles.sample(undefined) as Record<string, number | string>;
    // Exactly these four fields: the scored-position count would separate the classes
    // through repetition in this corpus, without the score and without the key.
    expect(Object.keys(sample).sort()).toEqual(['edit_preset', 'score', 'threshold', 'token_count']);
    expect(typeof sample.score).toBe('number');
    expect(sample.threshold).toBe(DETECTOR_THRESHOLD);
    expect(sample.token_count).toBe(320);
    expect(sample.edit_preset).toBe('none');
    const guess = thresholdGuess(sample.score as number);
    const result = await game.finish(guess);
    expect(result.won).toBe(guess === 1);
    expect(result.record).toMatchObject({
      construction: 'deepmind-addb4a1', editPreset: 'none', tokenCount: 320, calls: 1,
    });
    // The record (shown only after the game) keeps the exact count, as pinned in the kit fixture.
    const kit = JSON.parse(readFileSync('python/fixtures/vectors.json', 'utf8')) as { marked_scored_positions: number[] };
    expect((result.record as Record<string, unknown>).scoredPositions).toBe(kit.marked_scored_positions[47]);
    expect(kit.marked_scored_positions[47]).toBeGreaterThan(0);
    expect(result.record).not.toHaveProperty('bit');
    expect(result.record).not.toHaveProperty('index');
  });

  it('uses an unbiased class and rejection-sampled corpus index', async () => {
    const expectedGame = createTokenChallenge(fixture(1, 47));
    const expected = await expectedGame.oracles.sample(null) as Record<string, number>;
    const chunks = [Uint8Array.of(1), Uint8Array.of(255), Uint8Array.of(47)];
    const platform: TokenChallengePlatform = {
      randomBytes(length) {
        expect(length).toBe(1);
        const next = chunks.shift();
        if (!next) throw new Error('unexpected random request');
        return next;
      },
    };
    const game = createTokenChallenge(undefined, platform);
    const sample = await game.oracles.sample([]) as Record<string, number>;
    expect(sample.score).toBe(expected.score);
    expect((await game.finish(1)).won).toBe(true);
    expect(chunks).toHaveLength(0);
  });

  it('enforces one no-argument call, sticky failures and closed state', async () => {
    const argument = createTokenChallenge(fixture(0));
    await expect(argument.oracles.sample('please')).rejects.toThrow('takes no argument');
    await expect(argument.oracles.sample(null)).rejects.toThrow('takes no argument');

    const repeated = createTokenChallenge(fixture(0));
    await repeated.oracles.sample(null);
    await expect(repeated.oracles.sample(null)).rejects.toThrow('once');

    const closed = createTokenChallenge(fixture(0));
    await closed.finish(0);
    await expect(closed.oracles.sample(null)).rejects.toThrow('already closed');
  });

  it('accepts exactly the no-argument forms the Python runner sends', async () => {
    // Python's oracle.sample() arrives as [], oracle.sample(None) as null.
    for (const raw of [undefined, null, []]) {
      const game = createTokenChallenge(fixture(1, 3));
      await expect(game.oracles.sample(raw)).resolves.toMatchObject({ edit_preset: 'none' });
    }
    for (const raw of [0, false, '', [null], [[]], {}, Uint8Array.of()]) {
      const game = createTokenChallenge(fixture(1, 3));
      await expect(game.oracles.sample(raw)).rejects.toThrow('sample takes no argument.');
    }
  });

  it('explains each outcome with the answer and the true class', async () => {
    const right = createTokenChallenge(fixture(1, 0));
    await right.oracles.sample(null);
    expect(await right.finish(1)).toMatchObject({
      won: true, title: 'Correct text class',
      detail: 'You answered 1. This game used class 1 (watermarked).',
      distinguishing: { bit: 1, guess: 1 },
    });
    const wrong = createTokenChallenge(fixture(0, 0));
    expect(await wrong.finish(1)).toMatchObject({
      won: false, title: 'Incorrect text class',
      detail: 'You answered 1. This game used class 0 (unmarked).',
      distinguishing: { bit: 0, guess: 1 },
    });
  });

  it('rejects invalid answers, fixtures and random sources', async () => {
    for (const answer of ['0', 2, -1, true, null]) {
      const game = createTokenChallenge(fixture(0));
      expect(() => game.parseResult(answer)).toThrow('integer 0 or 1');
    }
    expect(() => createTokenChallenge({ bit: 2 as never, index: 0 })).toThrow('zero or one');
    expect(() => createTokenChallenge({ bit: 0, index: -1 })).toThrow('outside');
    expect(() => createTokenChallenge({ bit: 0, index: 48 })).toThrow('outside');
    expect(() => createTokenChallenge({ bit: 0, index: 1.5 })).toThrow('outside');
    expect(() => createTokenChallenge(undefined, { randomBytes: () => new Uint8Array() })).toThrow('invalid byte');
  });

  it('refuses a scorer result that is not in the pinned class distribution', () => {
    const invalidScorer = (() => ({
      score: 0.9, gSum: 1, tokenCount: 320, candidatePositions: 316,
      scoredPositions: 1, maskedRepeatedContext: 0, maskedAfterEos: 0,
      depth: 1, gValueCount: 1, perPosition: [], constructionId: 'deepmind-addb4a1',
    })) as never;
    expect(() => createTokenChallenge(fixture(0), undefined, invalidScorer))
      .toThrow('disagrees with the pinned corpus');
  });
});
