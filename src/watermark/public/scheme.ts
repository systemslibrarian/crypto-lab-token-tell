/**
 * A publicly-detectable watermark, at toy scale.
 *
 * PAPER-FAITHFUL in structure: Fairoze, Garg, Jha, Mahloujifar, Mahmoody and Wang,
 * "Publicly-Detectable Watermarking for Language Models", IACR Communications in
 * Cryptology 1(4), 2025 (doi:10.62056/ahmpdkp10; arXiv:2310.18491), Algorithms 2 to 6 and
 * Figure 1. The gadget is:
 *
 *   1. sample l_m tokens t from the model — the MESSAGE;
 *   2. sigma <- Sign_sk(H1(r || t)); c <- H2(r || t) XOR Encode(sigma);
 *   3. for each bit c_j, rejection-sample the next l_c tokens x until
 *      H3(r || m || x || c_prev) = c_j, where m is every block token planted so far and
 *      c_prev every bit planted so far.
 *
 * Detection (Algorithm 6) slides over every start, reads the message, re-derives the bits
 * from the block hashes, unmasks with H2, and runs Verify under the PUBLIC key. It needs
 * (pk, r) and nothing else: no model, no secret.
 *
 * Where this build departs from the paper — each one stated on the page as well:
 *
 *   - the signature is Ed25519 (RFC 8032), 512 bits, through WebCrypto; the paper's own
 *     implementation uses BLS signatures;
 *   - Encode is the identity and gamma = 0: no error-correcting code, so a block whose
 *     candidates cannot reach the target bit within a_max attempts FAILS the generation
 *     rather than planting an error;
 *   - l_c = 1 token per bit and beta = 1 bit per block, with the message length l_m kept
 *     separate (Figure 1 names the two lengths l_m and l_c; Algorithms 4-6 use one l);
 *   - the blocks start immediately after the message. Algorithm 6 line 6 reads block j
 *     from i + l + 1 + j*l, one past where Algorithm 4 appended it; this build reads them
 *     where they were written;
 *   - the "model" is a stationary toy: every position is drawn independently from one
 *     pinned GPT-2 next-token distribution (mid_entropy, 40 candidates, renormalised).
 *     The text it produces is word salad, and the page says so.
 */

import { sha256, sha512 } from '@noble/hashes/sha2.js';

import distributions from '../../data/pinned/distributions.json';

export const MESSAGE_TOKENS = 16;
export const SIGNATURE_BITS = 512;
export const BLOCK_TOKENS = 1;
export const MAX_ATTEMPTS = 256;
/** Tokens one message-signature gadget occupies: l_m + l_c * lambda_c. */
export const WINDOW_TOKENS = MESSAGE_TOKENS + BLOCK_TOKENS * SIGNATURE_BITS;

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const TAG_H1 = utf8('token-tell/pdw/H1');
const TAG_H2 = utf8('token-tell/pdw/H2');
const TAG_H3 = utf8('token-tell/pdw/H3');
const TAG_DRAW = utf8('token-tell/pdw/draw');

/** A signer holds the secret half; the scheme never sees the key itself. */
export interface Signer {
  sign(message: Uint8Array): Promise<Uint8Array>;
}

/** A verifier holds only the public half. */
export interface Verifier {
  verify(message: Uint8Array, signature: Uint8Array): Promise<boolean>;
}

export interface ToyModel {
  readonly prompt: readonly number[];
  readonly ids: readonly number[];
  readonly texts: readonly string[];
  readonly probs: readonly number[];
}

/** The pinned mid-entropy distribution, renormalised by a left fold, in pinned order. */
export function toyModel(): ToyModel {
  const d = distributions.distributions.mid_entropy;
  let total = 0;
  for (const c of d.candidates) total += c.probability;
  return {
    prompt: d.context_token_ids,
    ids: d.candidates.map((c) => c.token_id),
    texts: d.candidates.map((c) => c.token_text),
    probs: d.candidates.map((c) => c.probability / total),
  };
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

/** Tokens as 32-bit big-endian integers, concatenated. */
export function encodeTokens(tokens: readonly number[]): Uint8Array {
  const out = new Uint8Array(tokens.length * 4);
  const view = new DataView(out.buffer);
  tokens.forEach((token, i) => view.setUint32(i * 4, token, false));
  return out;
}

/** H1(r || t): the 32 bytes that get signed. */
export function h1(r: Uint8Array, message: readonly number[]): Uint8Array {
  return sha256(concat(TAG_H1, r, encodeTokens(message)));
}

/** H2(r || t): a 512-bit one-time pad that makes the codeword pseudorandom. */
export function h2(r: Uint8Array, message: readonly number[]): Uint8Array {
  return sha512(concat(TAG_H2, r, encodeTokens(message)));
}

/** Bits of a byte string, most significant bit of each byte first. */
export function bitsOf(bytes: Uint8Array): number[] {
  const bits: number[] = [];
  for (const byte of bytes) for (let k = 7; k >= 0; k--) bits.push((byte >> k) & 1);
  return bits;
}

export function bytesOf(bits: readonly number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((bit, i) => { if (bit) out[i >> 3] |= 0x80 >> (i & 7); });
  return out;
}

export function xor(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length !== b.length) throw new Error('xor needs two strings of one length.');
  return a.map((byte, i) => byte ^ b[i]);
}

/**
 * H3 over a growing chain. SHA-256 is streamed over tag || r || every block token so far,
 * and for each new block a copy of that state absorbs the new token, a second copy absorbs
 * the planted bits (one byte each), and the first bit of its digest is the block's bit.
 * The same bytes as hashing tag || r || m || x || c_prev from scratch, in O(1) tokens per
 * block instead of O(j).
 */
class BitChain {
  private state: ReturnType<typeof sha256.create>;
  private readonly planted: number[] = [];

  constructor(r: Uint8Array) {
    this.state = sha256.create().update(TAG_H3).update(r);
  }

  /** The bit block x would carry here, without committing to it. */
  probe(block: readonly number[]): { bit: number; next: ReturnType<typeof sha256.create> } {
    const next = this.state.clone().update(encodeTokens(block));
    const digest = next.clone().update(Uint8Array.from(this.planted)).digest();
    return { bit: digest[0] >> 7, next };
  }

  commit(next: ReturnType<typeof sha256.create>, bit: number): void {
    this.state.destroy();
    this.state = next;
    this.planted.push(bit);
  }

  get bits(): readonly number[] { return this.planted; }
}

/**
 * The sampler's randomness: u_k = top 53 bits of SHA-256(tag || seed || k) over 2^53.
 * Seeded so a run can be reproduced — the Python vectors are built from the same stream.
 */
export class Draws {
  private counter = 0;
  constructor(private readonly seed: Uint8Array) {
    if (seed.length !== 32) throw new Error('The sampling seed must be 32 bytes.');
  }
  uniform(): number {
    const k = new Uint8Array(4);
    new DataView(k.buffer).setUint32(0, this.counter, false);
    this.counter += 1;
    const d = sha256(concat(TAG_DRAW, this.seed, k));
    const view = new DataView(d.buffer, d.byteOffset, 8);
    const top = (BigInt(view.getUint32(0, false)) << 32n) | BigInt(view.getUint32(4, false));
    return Number(top >> 11n) / 2 ** 53;
  }
  get used(): number { return this.counter; }
}

/** One token from the toy model: the first index whose running sum exceeds u. */
export function drawToken(draws: Draws, model: ToyModel): number {
  const u = draws.uniform();
  let acc = 0;
  for (let i = 0; i < model.ids.length; i++) {
    acc += model.probs[i];
    if (u < acc) return model.ids[i];
  }
  return model.ids[model.ids.length - 1];
}

/** Plain, unwatermarked output of the same toy model. */
export function plainSample(seed: Uint8Array, count: number, model: ToyModel = toyModel()): number[] {
  const draws = new Draws(seed);
  return Array.from({ length: count }, () => drawToken(draws, model));
}

export interface Planting {
  readonly blocks: number[];
  /** Model draws each block took before its hash reached the target bit. */
  readonly attempts: number[];
}

/**
 * Plant a 512-bit codeword into blocks by rejection sampling (Algorithm 5, gamma_max = 0).
 * Public: it needs r and nothing else, which is why ANYONE can plant ANY bits — what they
 * cannot do is plant bits that unmask to a valid signature.
 */
export function plantBits(
  r: Uint8Array,
  codeword: readonly number[],
  draws: Draws,
  model: ToyModel,
): Planting {
  const chain = new BitChain(r);
  const blocks: number[] = [];
  const attempts: number[] = [];
  for (const [j, bit] of codeword.entries()) {
    let planted = false;
    for (let a = 1; a <= MAX_ATTEMPTS; a++) {
      const x = drawToken(draws, model);
      const { bit: got, next } = chain.probe([x]);
      if (got === bit) {
        chain.commit(next, bit);
        blocks.push(x);
        attempts.push(a);
        planted = true;
        break;
      }
    }
    if (!planted) {
      throw new Error(`Rejection sampling could not plant bit ${j + 1} within ${MAX_ATTEMPTS} ` +
        'draws. With no error-correcting code (gamma = 0) the generation stops rather than ' +
        'plant a wrong bit.');
    }
  }
  return { blocks, attempts };
}

/**
 * For each planted block, the model's probability mass on candidates whose hash bit is 1
 * at that point of the chain. The distortion-freeness argument needs it near one half; at
 * this toy scale it is measured rather than assumed. Forty probes per block make this the
 * expensive half of a generation, so it is a separate pass that yields to the browser.
 */
export async function measureMassOnOne(
  r: Uint8Array,
  blocks: readonly number[],
  model: ToyModel,
  yieldEvery = 64,
): Promise<number[]> {
  const chain = new BitChain(r);
  const out: number[] = [];
  for (const [j, block] of blocks.entries()) {
    let mass = 0;
    for (let v = 0; v < model.ids.length; v++) {
      if (chain.probe([model.ids[v]]).bit === 1) mass += model.probs[v];
    }
    out.push(mass);
    const { bit, next } = chain.probe([block]);
    chain.commit(next, bit);
    if ((j + 1) % yieldEvery === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return out;
}

export interface Generation extends Planting {
  readonly massOnOne: number[];
  readonly message: number[];
  readonly signature: Uint8Array;
  readonly codeword: number[];
  /** message followed by blocks: the WINDOW_TOKENS tokens that carry the mark. */
  readonly window: number[];
  readonly drawsUsed: number;
}

/** Algorithm 4 for one gadget: message, sign, mask, plant. */
export async function watermark(
  signer: Signer,
  r: Uint8Array,
  seed: Uint8Array,
  model: ToyModel = toyModel(),
): Promise<Generation> {
  if (r.length !== 32) throw new Error('r must be 32 bytes.');
  const draws = new Draws(seed);
  const message = Array.from({ length: MESSAGE_TOKENS }, () => drawToken(draws, model));
  const signature = await signer.sign(h1(r, message));
  if (signature.length * 8 !== SIGNATURE_BITS) {
    throw new Error(`The signature is ${signature.length * 8} bits; this scheme carries ${SIGNATURE_BITS}.`);
  }
  const codeword = bitsOf(xor(h2(r, message), signature));
  const planting = plantBits(r, codeword, draws, model);
  return {
    ...planting,
    massOnOne: await measureMassOnOne(r, planting.blocks, model),
    message,
    signature,
    codeword,
    window: [...message, ...planting.blocks],
    drawsUsed: draws.used,
  };
}

/** The public embedding with an arbitrary 64-byte payload in place of a signature. */
export function embed(
  r: Uint8Array,
  message: readonly number[],
  payload: Uint8Array,
  seed: Uint8Array,
  model: ToyModel = toyModel(),
): number[] {
  const codeword = bitsOf(xor(h2(r, message), payload));
  return [...message, ...plantBits(r, codeword, new Draws(seed), model).blocks];
}

/** What one start of the window yields: the message, its bits, and the unmasked value. */
export interface Candidate {
  readonly start: number;
  readonly message: number[];
  readonly recovered: Uint8Array;
}

export function candidateAt(r: Uint8Array, tokens: readonly number[], start: number): Candidate {
  const message = tokens.slice(start, start + MESSAGE_TOKENS);
  const chain = new BitChain(r);
  for (let j = 0; j < SIGNATURE_BITS; j++) {
    const { bit, next } = chain.probe([tokens[start + MESSAGE_TOKENS + j]]);
    chain.commit(next, bit);
  }
  return { start, message, recovered: xor(h2(r, message), bytesOf(chain.bits)) };
}

export interface Detection {
  readonly verified: boolean;
  /** Token index of the first window whose signature verified, or null. */
  readonly start: number | null;
  /** Windows examined: every start Algorithm 6 visits, or up to the first hit. */
  readonly windowsTried: number;
  readonly tokenCount: number;
  readonly candidate: Candidate | null;
}

/** Algorithm 6: every start, first verifying window wins. */
export async function detect(
  verifier: Verifier,
  r: Uint8Array,
  tokens: readonly number[],
): Promise<Detection> {
  let tried = 0;
  for (let start = 0; start + WINDOW_TOKENS <= tokens.length; start++) {
    tried += 1;
    const candidate = candidateAt(r, tokens, start);
    if (await verifier.verify(h1(r, candidate.message), candidate.recovered)) {
      return { verified: true, start, windowsTried: tried, tokenCount: tokens.length, candidate };
    }
  }
  return { verified: false, start: null, windowsTried: tried, tokenCount: tokens.length, candidate: null };
}
