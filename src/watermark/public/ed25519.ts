/**
 * Ed25519 (RFC 8032) through WebCrypto, behind the two narrow interfaces the scheme uses.
 *
 * The split is the point of Act IX: `Signer` closes over a private CryptoKey the page
 * generates as NON-EXTRACTABLE, so no code on the page can read its bytes back, and
 * `Verifier` is built from the 32 raw bytes of the public key alone. The detector is only
 * ever handed a Verifier.
 */

import type { Signer, Verifier } from './scheme.ts';

const ED25519 = { name: 'Ed25519' } as const;

/** PKCS#8 wrapping of a 32-byte Ed25519 seed (RFC 8410): a fixed 16-byte prefix. */
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error('WebCrypto is unavailable here — crypto.subtle exists only in a secure ' +
      'context — so Ed25519 cannot sign or verify on this page.');
  }
  return s;
}

const view = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => Uint8Array.from(bytes);

function signerFor(key: CryptoKey): Signer {
  return {
    async sign(message) {
      return new Uint8Array(await subtle().sign(ED25519, key, view(message)));
    },
  };
}

export interface PublicVerifier extends Verifier {
  /** The CryptoKey the verifier holds; its `type` is 'public' by construction. */
  readonly key: CryptoKey;
  readonly publicKey: Uint8Array;
}

/** A verifier from the public key's 32 raw bytes, and nothing else. */
export async function verifierFromPublicKey(publicKey: Uint8Array): Promise<PublicVerifier> {
  if (publicKey.length !== 32) throw new Error('An Ed25519 public key is 32 bytes.');
  const key = await subtle().importKey('raw', view(publicKey), ED25519, true, ['verify']);
  return {
    key,
    publicKey: Uint8Array.from(publicKey),
    async verify(message, signature) {
      if (signature.length !== 64) return false;
      return subtle().verify(ED25519, key, view(signature), view(message));
    },
  };
}

/** A signer from a known 32-byte seed — used for the RFC 8032 vectors and the fixture. */
export async function signerFromSeed(seed: Uint8Array): Promise<Signer> {
  if (seed.length !== 32) throw new Error('An Ed25519 seed is 32 bytes.');
  const pkcs8 = new Uint8Array(PKCS8_PREFIX.length + 32);
  pkcs8.set(PKCS8_PREFIX);
  pkcs8.set(seed, PKCS8_PREFIX.length);
  const key = await subtle().importKey('pkcs8', pkcs8, ED25519, false, ['sign']);
  return signerFor(key);
}

export interface FreshKeys {
  readonly signer: Signer;
  readonly verifier: PublicVerifier;
  /** Always false: checked here rather than assumed. */
  readonly privateKeyExtractable: boolean;
}

/** A new keypair whose private half cannot be exported by anything on the page. */
export async function freshKeys(): Promise<FreshKeys> {
  const pair = await subtle().generateKey(ED25519, false, ['sign', 'verify']) as CryptoKeyPair;
  if (pair.privateKey.extractable) throw new Error('The private key came back extractable.');
  const raw = new Uint8Array(await subtle().exportKey('raw', pair.publicKey));
  return {
    signer: signerFor(pair.privateKey),
    verifier: await verifierFromPublicKey(raw),
    privateKeyExtractable: pair.privateKey.extractable,
  };
}
