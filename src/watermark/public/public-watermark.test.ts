/**
 * Act IX's unit suite. Three sources of expected values, none of them this code's output:
 *
 *   - RFC 8032 section 7.1 for Ed25519 (TEST 1, 2, 3 and SHA(abc), copied from the RFC);
 *   - src/data/pinned/public-watermark-vectors.json, written by
 *     tools/public_watermark_vectors.py — a separate Python implementation of the scheme
 *     whose Ed25519 is the RFC's own section 6 illustration, not WebCrypto;
 *   - for the key-holder spoof, the lab's reference-checked g-value path (computeGValues),
 *     which reaches the same g-values by a different route than the spoof walks.
 */

import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

import vectors from '../../data/pinned/public-watermark-vectors.json';
import { defaultConstruction, watermarkParams } from '../../lab-config.ts';
import { deleteTokens, makeRandom, replaceTokens, truncate } from '../edits.ts';
import { computeGValues } from '../gvalues.ts';
import { scoreTokens } from '../score.ts';
import { signerFromSeed, verifierFromPublicKey, freshKeys } from './ed25519.ts';
import {
  MAX_ATTEMPTS, MESSAGE_TOKENS, SIGNATURE_BITS, WINDOW_TOKENS, Draws, bitsOf, bytesOf, detect,
  embed, encodeTokens, h1, h2, plainSample, plantBits, toyModel, watermark, xor,
} from './scheme.ts';
import { keyHolderSpoof } from './spoof.ts';
import { thresholdForLength } from '../../ui/score-card.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);

const RFC8032 = [
  {
    name: 'TEST 1',
    secret: '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60',
    public: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
    message: '',
    signature: 'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155' +
      '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
  },
  {
    name: 'TEST 2',
    secret: '4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb',
    public: '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c',
    message: '72',
    signature: '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da' +
      '085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00',
  },
  {
    name: 'TEST 3',
    secret: 'c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7',
    public: 'fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025',
    message: 'af82',
    signature: '6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac' +
      '18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a',
  },
  {
    name: 'TEST SHA(abc)',
    secret: '833fe62409237b9d62ec77587520911e9a759cec1d19755b7da901b96dca3d42',
    public: 'ec172b93ad5e563bf4932c70e1245034c35467ef2efd4d64ebf819683467e2bf',
    message: 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a' +
      '2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    signature: 'dc2a4459e7369633a52b1bf277839a00201009a3efbf3ecb69bea2186c26b589' +
      '09351fc9ac90b3ecfdfbc7c66431e0303dca179c138ac17ad9bef1177331a704',
  },
];

const fixtureR = hexToBytes(vectors.r_hex);
const fixtureSeed = hexToBytes(vectors.seed_hex);
const label = (s: string) => sha256(utf8(`token-tell/pdw/fixture/${s}`));

async function fixture() {
  const signer = await signerFromSeed(hexToBytes(vectors.key.secret_hex));
  const verifier = await verifierFromPublicKey(hexToBytes(vectors.key.public_hex));
  const generation = await watermark(signer, fixtureR, fixtureSeed);
  return { signer, verifier, generation };
}

describe('Ed25519 through WebCrypto against RFC 8032 section 7.1', () => {
  for (const v of RFC8032) {
    it(`${v.name}: signs to the RFC's signature and verifies it`, async () => {
      const signer = await signerFromSeed(hexToBytes(v.secret));
      const verifier = await verifierFromPublicKey(hexToBytes(v.public));
      const message = hexToBytes(v.message);
      expect(bytesToHex(await signer.sign(message))).toBe(v.signature);
      expect(await verifier.verify(message, hexToBytes(v.signature))).toBe(true);
      const flipped = hexToBytes(v.signature);
      flipped[0] ^= 1;
      expect(await verifier.verify(message, flipped)).toBe(false);
    });
  }

  it('refuses a public key, a seed or a signature of the wrong length', async () => {
    await expect(verifierFromPublicKey(new Uint8Array(31))).rejects.toThrow(/32 bytes/);
    await expect(signerFromSeed(new Uint8Array(33))).rejects.toThrow(/32 bytes/);
    const verifier = await verifierFromPublicKey(hexToBytes(RFC8032[0].public));
    expect(await verifier.verify(new Uint8Array(), hexToBytes(RFC8032[0].signature).slice(0, 63))).toBe(false);
  });

  it('generates a keypair whose private half cannot be exported', async () => {
    const keys = await freshKeys();
    expect(keys.privateKeyExtractable).toBe(false);
    expect(keys.verifier.key.type).toBe('public');
    expect(keys.verifier.publicKey).toHaveLength(32);
    const signature = await keys.signer.sign(utf8('x'));
    expect(await keys.verifier.verify(utf8('x'), signature)).toBe(true);
  });
});

describe('the scheme against the independent Python vectors', () => {
  it('reproduces the message, H1, H2, the signature and the codeword', async () => {
    const { generation } = await fixture();
    expect(generation.message).toEqual(vectors.message_ids);
    expect(bytesToHex(h1(fixtureR, generation.message))).toBe(vectors.h1_hex);
    expect(bytesToHex(h2(fixtureR, generation.message))).toBe(vectors.h2_hex);
    expect(bytesToHex(generation.signature)).toBe(vectors.signature_hex);
    expect(bytesToHex(bytesOf(generation.codeword))).toBe(vectors.codeword_hex);
  });

  it('plants every bit with the same tokens, the same attempts and the same draws', async () => {
    const { generation } = await fixture();
    expect(generation.blocks).toEqual(vectors.block_ids);
    expect(generation.attempts).toEqual(vectors.attempts);
    expect(generation.drawsUsed).toBe(vectors.draws_used);
    expect(generation.window).toHaveLength(WINDOW_TOKENS);
    expect(bytesToHex(sha256(encodeTokens(generation.window)))).toBe(vectors.gadget_sha256);
    // Every draw after the message went to a block attempt.
    expect(generation.attempts.reduce((a, b) => a + b, 0)).toBe(vectors.draws_used - MESSAGE_TOKENS);
  });

  it('agrees with Python on every detection case, window start included', async () => {
    const { generation, verifier } = await fixture();
    const model = toyModel();
    const text = [...model.prompt, ...generation.window];
    const editedBlock = [...text];
    const blockIndex = model.prompt.length + MESSAGE_TOKENS;
    editedBlock[blockIndex] = model.ids.find((t) => t !== editedBlock[blockIndex])!;
    const editedMessage = [...text];
    editedMessage[model.prompt.length] = model.ids.find((t) => t !== editedMessage[model.prompt.length])!;
    const human = vectors.human_sentence_ids;
    const humanFirst = [1212, ...human.slice(1)];
    const cases: Record<string, number[]> = {
      prompt_then_gadget: text,
      block_token_edited: editedBlock,
      message_token_edited: editedMessage,
      human_sentence_appended: [...text, ...human],
      human_sentence_prefixed: [...humanFirst, ...generation.window],
      random_sigma_embedded: embed(fixtureR, generation.message,
        sha512(utf8('token-tell/pdw/fixture/forged-sigma')), label('forge-seed')),
      genuine_sigma_after_new_message: embed(fixtureR,
        plainSample(label('fresh'), MESSAGE_TOKENS), generation.signature, label('reuse-seed')),
      unmarked_same_length: plainSample(label('unmarked'), WINDOW_TOKENS),
    };
    for (const [name, tokens] of Object.entries(cases)) {
      const expected = vectors.detections[name as keyof typeof vectors.detections];
      expect(bytesToHex(sha256(encodeTokens(tokens))), name).toBe(expected.tokens_sha256);
      const result = await detect(verifier, fixtureR, tokens);
      expect({ verified: result.verified, start: result.start }, name)
        .toEqual({ verified: expected.verified, start: expected.start });
    }
  });
});

describe('soundness: what holding only (pk, r) cannot do', () => {
  it('a random 512-bit payload planted with the public embedding never verifies', async () => {
    const { generation, verifier } = await fixture();
    for (let i = 0; i < 8; i++) {
      const forged = embed(fixtureR, generation.message, sha512(utf8(`payload ${i}`)), label(`f${i}`));
      expect((await detect(verifier, fixtureR, forged)).verified).toBe(false);
    }
  });

  it('the genuine signature moved behind a different message does not verify', async () => {
    const { generation, verifier } = await fixture();
    const message = [...generation.message];
    message[MESSAGE_TOKENS - 1] = toyModel().ids.find((t) => t !== message[MESSAGE_TOKENS - 1])!;
    const moved = embed(fixtureR, message, generation.signature, label('moved'));
    expect((await detect(verifier, fixtureR, moved)).verified).toBe(false);
  });

  it('the same window under a different public key, or a different r, does not verify', async () => {
    const { generation } = await fixture();
    const other = await verifierFromPublicKey(hexToBytes(RFC8032[1].public));
    expect((await detect(other, fixtureR, generation.window)).verified).toBe(false);
    const { verifier } = await fixture();
    const wrongR = Uint8Array.from(fixtureR);
    wrongR[31] ^= 1;
    expect((await detect(verifier, wrongR, generation.window)).verified).toBe(false);
  });

  it('a copied window verifies wherever it is put — the overlap the soundness definition excludes', async () => {
    const { generation, verifier } = await fixture();
    const padded = [...plainSample(label('before'), 40), ...generation.window, ...plainSample(label('after'), 9)];
    const result = await detect(verifier, fixtureR, padded);
    expect(result.verified).toBe(true);
    expect(result.start).toBe(40);
    expect(result.windowsTried).toBe(41);
  });
});

describe('fail-closed paths', () => {
  it('a generation whose bit cannot be reached stops instead of planting a wrong bit', () => {
    const model = toyModel();
    const single = { ...model, ids: [model.ids[0]], texts: [model.texts[0]], probs: [1] };
    // With one candidate every block's hash is fixed; find the first bit it cannot carry.
    const r = fixtureR;
    let impossible: number[];
    try {
      plantBits(r, [0], new Draws(fixtureSeed), single);
      impossible = [1];
    } catch {
      impossible = [0];
    }
    expect(() => plantBits(r, impossible, new Draws(fixtureSeed), single))
      .toThrow(new RegExp(`within ${MAX_ATTEMPTS} draws`));
  });

  it('refuses a signature that is not 512 bits, an r or a seed that is not 32 bytes', async () => {
    const short = { sign: async () => new Uint8Array(32) };
    await expect(watermark(short, fixtureR, fixtureSeed)).rejects.toThrow(/256 bits/);
    const { signer } = await fixture();
    await expect(watermark(signer, new Uint8Array(16), fixtureSeed)).rejects.toThrow(/r must be 32/);
    await expect(watermark(signer, fixtureR, new Uint8Array(8))).rejects.toThrow(/seed must be 32/);
    expect(() => xor(new Uint8Array(2), new Uint8Array(3))).toThrow(/one length/);
  });

  it('a text shorter than one window examines no window and is not verified', async () => {
    const { generation, verifier } = await fixture();
    const result = await detect(verifier, fixtureR, generation.window.slice(1));
    expect(result).toMatchObject({ verified: false, start: null, windowsTried: 0, candidate: null });
  });
});

describe('robustness: the edits Act IV sweeps, against the public detector', () => {
  it('the edit generator is the xorshift32 Act IV has always used', () => {
    // xorshift32 from state 1: 1 ^ 1<<13 = 8193; ^ >>>17 leaves it; ^ <<5 gives 270369.
    expect(makeRandom(1)() * 2 ** 32).toBe(270369);
    expect(makeRandom(0)() * 2 ** 32).toBe(270369);
  });

  it('deletion and replacement use the seeds Act IV has always used', () => {
    // Written out again rather than imported: Act IV's seed formulas and xorshift32.
    const xorshift = (seed: number) => {
      let x = seed >>> 0 || 1;
      return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
    };
    const tokens = Array.from({ length: 300 }, (_, i) => 1000 + (i % 37));
    for (const strength of [0.01, 0.25]) {
      for (const repeat of [0, 4]) {
        const d = xorshift(1000 + Math.round(strength * 1000) * 17 + repeat);
        expect(deleteTokens(tokens, strength, repeat)).toEqual(tokens.filter(() => d() >= strength));
        const vocabulary = Array.from(new Set(tokens));
        const q = xorshift(5000 + Math.round(strength * 1000) * 31 + repeat);
        expect(replaceTokens(tokens, strength, repeat)).toEqual(
          tokens.map((t) => (q() < strength ? vocabulary[Math.floor(q() * vocabulary.length)] : t)));
      }
    }
    expect(replaceTokens(tokens, 0.25, 0)).not.toEqual(tokens);
    expect(truncate(tokens, 0.1)).toEqual(tokens.slice(0, 270));
  });

  it('one edit anywhere inside the window breaks verification, and truncation into it too', async () => {
    const { generation, verifier } = await fixture();
    const text = [...toyModel().prompt, ...generation.window];
    expect((await detect(verifier, fixtureR, truncate(text, 0.01))).verified).toBe(false);
    const deleted = deleteTokens(text, 0.01, 0);
    expect(deleted.length).toBeLessThan(text.length);
    expect((await detect(verifier, fixtureR, deleted)).verified).toBe(false);
    const replaced = replaceTokens(text, 0.05, 0);
    expect(replaced).not.toEqual(text);
    expect((await detect(verifier, fixtureR, replaced)).verified).toBe(false);
  });
});

describe('the symmetric forgery: a SynthID key holder manufactures evidence', () => {
  it('picks, at every position, a word whose g-value sum is the largest available', () => {
    const model = toyModel();
    const tokens = keyHolderSpoof(model.prompt, model.ids, 60, watermarkParams, defaultConstruction);
    expect(tokens).toHaveLength(model.prompt.length + 60);
    const context = watermarkParams.ngramLen - 1;
    for (let p = model.prompt.length; p < tokens.length; p++) {
      const sums = model.ids.map((candidate) => {
        const window = [...tokens.slice(p - context, p), candidate];
        return computeGValues(window, watermarkParams, defaultConstruction)[0].reduce((a, b) => a + b, 0);
      });
      const chosen = computeGValues(tokens.slice(p - context, p + 1), watermarkParams, defaultConstruction)[0]
        .reduce((a, b) => a + b, 0);
      expect(chosen).toBe(Math.max(...sums));
    }
  });

  it('scores far above an unwatermarked draw of the same toy model under the same key', () => {
    const model = toyModel();
    const spoof = scoreTokens(
      keyHolderSpoof(model.prompt, model.ids, 200, watermarkParams, defaultConstruction),
      watermarkParams, defaultConstruction,
    );
    const plain = scoreTokens([...model.prompt, ...plainSample(label('plain'), 200)],
      watermarkParams, defaultConstruction);
    const cutoff = thresholdForLength(spoof.tokenCount).value!;
    expect(cutoff).toBeGreaterThan(0.5);
    expect(spoof.score!).toBeGreaterThan(cutoff + 0.1);
    expect(plain.score!).toBeLessThan(cutoff);
    expect(plain.score!).toBeLessThan(0.56);
    expect(() => keyHolderSpoof([1, 2], model.ids, 5, watermarkParams, defaultConstruction))
      .toThrow(/context/);
  });
});

describe('the toy model and the bits', () => {
  it('renormalises the pinned distribution and draws only its tokens', () => {
    const model = toyModel();
    expect(model.ids).toHaveLength(40);
    expect(model.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const draws = plainSample(label('range'), 500);
    expect(draws.every((t) => model.ids.includes(t))).toBe(true);
    expect(bitsOf(Uint8Array.from([0x80, 0x01]))).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(bitsOf(bytesOf(bitsOf(label('x'))))).toEqual(bitsOf(label('x')));
    expect(SIGNATURE_BITS).toBe(512);
  });

  it('measures the mass on each hash class instead of assuming it is one half', async () => {
    const { generation } = await fixture();
    expect(generation.massOnOne).toHaveLength(SIGNATURE_BITS);
    // Exactly the Python pass: same candidates, same order of addition, same doubles.
    expect(generation.massOnOne).toEqual(vectors.mass_on_one);
    expect(generation.massOnOne.every((m) => m > 0 && m < 1)).toBe(true);
    const meanBias = generation.massOnOne.reduce((a, m) => a + Math.abs(m - 0.5), 0) / SIGNATURE_BITS;
    // Statistical, not exact: 40 candidates with min-entropy 2.65 bits per block leave a
    // visible imbalance. The page reports the measured figure.
    expect(meanBias).toBeGreaterThan(0.01);
    expect(meanBias).toBeLessThan(0.2);
  });
});
