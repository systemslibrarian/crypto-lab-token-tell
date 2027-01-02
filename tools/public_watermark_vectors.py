"""Independent expected values for Act IX, the publicly-detectable watermark.

No published test vectors exist for this embedding: Fairoze, Garg, Jha, Mahloujifar,
Mahmoody and Wang (IACR Communications in Cryptology 1(4), 2025; arXiv:2310.18491) give
the construction (their Algorithms 2 to 6) and no byte-level vectors. So the vectors the
unit suite holds the TypeScript to are produced here, by a second implementation that
shares no code with the lab:

  * Ed25519 is the pure-Python illustration from RFC 8032 section 6, copied below and
    checked against that RFC's own section 7.1 vectors before anything else runs. The lab
    signs through WebCrypto, so the two signatures come from unrelated code.
  * SHA-256 and SHA-512 are Python's hashlib; the lab uses @noble/hashes.
  * Sampling, hashing order, the bit order of the codeword and the detector's sliding
    window are re-implemented from the paper and from docs/decisions-public-detection.md, not
    translated from the TypeScript.

Standard library only. Run from the repository root:

  python3 tools/public_watermark_vectors.py          # writes the JSON
  python3 tools/public_watermark_vectors.py --check  # fails if the JSON would change
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DISTRIBUTIONS = ROOT / "src" / "data" / "pinned" / "distributions.json"
OUTPUT = ROOT / "src" / "data" / "pinned" / "public-watermark-vectors.json"

# ---------------------------------------------------------------------------------------
# RFC 8032 section 6, "Ed25519 Python Illustration", verbatim apart from layout.
# ---------------------------------------------------------------------------------------


def sha512(s):
    return hashlib.sha512(s).digest()


p = 2**255 - 19


def modp_inv(x):
    return pow(x, p - 2, p)


d = -121665 * modp_inv(121666) % p
q = 2**252 + 27742317777372353535851937790883648493


def sha512_modq(s):
    return int.from_bytes(sha512(s), "little") % q


def point_add(P, Q):
    A, B = (P[1] - P[0]) * (Q[1] - Q[0]) % p, (P[1] + P[0]) * (Q[1] + Q[0]) % p
    C, D = 2 * P[3] * Q[3] * d % p, 2 * P[2] * Q[2] % p
    E, F, G, H = B - A, D - C, D + C, B + A
    return (E * F, G * H, F * G, E * H)


def point_mul(s, P):
    Q = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            Q = point_add(Q, P)
        P = point_add(P, P)
        s >>= 1
    return Q


def point_equal(P, Q):
    if (P[0] * Q[2] - Q[0] * P[2]) % p != 0:
        return False
    if (P[1] * Q[2] - Q[1] * P[2]) % p != 0:
        return False
    return True


modp_sqrt_m1 = pow(2, (p - 1) // 4, p)


def recover_x(y, sign):
    if y >= p:
        return None
    x2 = (y * y - 1) * modp_inv(d * y * y + 1)
    if x2 == 0:
        if sign:
            return None
        return 0
    x = pow(x2, (p + 3) // 8, p)
    if (x * x - x2) % p != 0:
        x = x * modp_sqrt_m1 % p
    if (x * x - x2) % p != 0:
        return None
    if (x & 1) != sign:
        x = p - x
    return x


g_y = 4 * modp_inv(5) % p
g_x = recover_x(g_y, 0)
G = (g_x, g_y, 1, g_x * g_y % p)


def point_compress(P):
    zinv = modp_inv(P[2])
    x = P[0] * zinv % p
    y = P[1] * zinv % p
    return int.to_bytes(y | ((x & 1) << 255), 32, "little")


def point_decompress(s):
    if len(s) != 32:
        raise Exception("Invalid input length for decompression")
    y = int.from_bytes(s, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = recover_x(y, sign)
    if x is None:
        return None
    return (x, y, 1, x * y % p)


def secret_expand(secret):
    if len(secret) != 32:
        raise Exception("Bad size of private key")
    h = sha512(secret)
    a = int.from_bytes(h[:32], "little")
    a &= (1 << 254) - 8
    a |= 1 << 254
    return (a, h[32:])


def secret_to_public(secret):
    (a, _dummy) = secret_expand(secret)
    return point_compress(point_mul(a, G))


def sign(secret, msg):
    a, prefix = secret_expand(secret)
    A = point_compress(point_mul(a, G))
    r = sha512_modq(prefix + msg)
    R = point_mul(r, G)
    Rs = point_compress(R)
    h = sha512_modq(Rs + A + msg)
    s = (r + h * a) % q
    return Rs + int.to_bytes(s, 32, "little")


def verify(public, msg, signature):
    if len(public) != 32:
        raise Exception("Bad public key length")
    if len(signature) != 64:
        return False
    A = point_decompress(public)
    if not A:
        return False
    Rs = signature[:32]
    R = point_decompress(Rs)
    if not R:
        return False
    s = int.from_bytes(signature[32:], "little")
    if s >= q:
        return False
    h = sha512_modq(Rs + public + msg)
    sB = point_mul(s, G)
    hA = point_mul(h, A)
    return point_equal(sB, point_add(R, hA))


# RFC 8032 section 7.1: TEST 1, TEST 2, TEST 3 and TEST SHA(abc), copied from the RFC.
RFC8032_VECTORS = [
    ("TEST 1",
     "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
     "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
     "",
     "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
     "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
    ("TEST 2",
     "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
     "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
     "72",
     "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da"
     "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ("TEST 3",
     "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
     "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
     "af82",
     "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac"
     "18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
    ("TEST SHA(abc)",
     "833fe62409237b9d62ec77587520911e9a759cec1d19755b7da901b96dca3d42",
     "ec172b93ad5e563bf4932c70e1245034c35467ef2efd4d64ebf819683467e2bf",
     "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a"
     "2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
     "dc2a4459e7369633a52b1bf277839a00201009a3efbf3ecb69bea2186c26b589"
     "09351fc9ac90b3ecfdfbc7c66431e0303dca179c138ac17ad9bef1177331a704"),
]


def self_check_ed25519() -> None:
    for name, secret, public, message, signature in RFC8032_VECTORS:
        sk, pk, msg, sig = (bytes.fromhex(x) for x in (secret, public, message, signature))
        if secret_to_public(sk) != pk:
            raise SystemExit(f"RFC 8032 {name}: public key mismatch")
        if sign(sk, msg) != sig:
            raise SystemExit(f"RFC 8032 {name}: signature mismatch")
        if not verify(pk, msg, sig):
            raise SystemExit(f"RFC 8032 {name}: verification failed")


# ---------------------------------------------------------------------------------------
# The scheme, re-implemented from Fairoze et al. Algorithms 2-6 and docs/decisions-public-detection.md
# ---------------------------------------------------------------------------------------

MESSAGE_TOKENS = 16        # l_m
SIGNATURE_BITS = 512       # lambda_c, with Encode the identity (gamma = 0)
BLOCK_TOKENS = 1           # l_c
MAX_ATTEMPTS = 256         # a_max

TAG_H1 = b"token-tell/pdw/H1"
TAG_H2 = b"token-tell/pdw/H2"
TAG_H3 = b"token-tell/pdw/H3"
TAG_DRAW = b"token-tell/pdw/draw"


def enc(tokens) -> bytes:
    return b"".join(int(t).to_bytes(4, "big") for t in tokens)


def h1(r: bytes, message) -> bytes:
    return hashlib.sha256(TAG_H1 + r + enc(message)).digest()


def h2(r: bytes, message) -> bytes:
    return hashlib.sha512(TAG_H2 + r + enc(message)).digest()


def h3(r: bytes, blocks, previous_bits) -> int:
    # H3(r || m || x || c_prev): the tokens of every block so far, the current one last,
    # then one byte per bit already planted.
    digest = hashlib.sha256(TAG_H3 + r + enc(blocks) + bytes(previous_bits)).digest()
    return digest[0] >> 7


def bits_of(data: bytes):
    return [(byte >> (7 - k)) & 1 for byte in data for k in range(8)]


def bytes_of(bits) -> bytes:
    out = bytearray(len(bits) // 8)
    for index, bit in enumerate(bits):
        if bit:
            out[index // 8] |= 0x80 >> (index % 8)
    return bytes(out)


class Draws:
    """u_k = top 53 bits of SHA-256(tag || seed || k) / 2^53, k = 0, 1, 2, ..."""

    def __init__(self, seed: bytes):
        self.seed = seed
        self.count = 0

    def uniform(self) -> float:
        digest = hashlib.sha256(TAG_DRAW + self.seed + self.count.to_bytes(4, "big")).digest()
        self.count += 1
        return (int.from_bytes(digest[:8], "big") >> 11) / 2**53


def toy_model():
    data = json.loads(DISTRIBUTIONS.read_text())["distributions"]["mid_entropy"]
    ids = [c["token_id"] for c in data["candidates"]]
    weights = [c["probability"] for c in data["candidates"]]
    total = 0.0
    for w in weights:
        total += w
    return data["context_token_ids"], ids, [w / total for w in weights]


def draw_token(draws: Draws, ids, probs) -> int:
    u = draws.uniform()
    acc = 0.0
    for token, prob in zip(ids, probs):
        acc += prob
        if u < acc:
            return token
    return ids[-1]


def watermark(secret: bytes, r: bytes, seed: bytes):
    _prompt, ids, probs = toy_model()
    draws = Draws(seed)
    message = [draw_token(draws, ids, probs) for _ in range(MESSAGE_TOKENS)]
    sigma = sign(secret, h1(r, message))
    codeword = bits_of(bytes(a ^ b for a, b in zip(h2(r, message), sigma)))
    blocks, planted, attempts = [], [], []
    for bit in codeword:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            x = draw_token(draws, ids, probs)
            if h3(r, blocks + [x], planted) == bit:
                break
        else:
            raise SystemExit("rejection sampling exhausted a_max; gamma = 0 allows no error")
        blocks.append(x)
        planted.append(bit)
        attempts.append(attempt)
    return {
        "message": message, "sigma": sigma, "codeword": codeword,
        "blocks": blocks, "attempts": attempts, "draws": draws.count,
    }


def mass_on_one(r: bytes, blocks):
    """For each block, the model mass on candidates whose H3 bit is 1 at that chain point."""
    _prompt, ids, probs = toy_model()
    out, so_far, planted = [], [], []
    for block in blocks:
        mass = 0.0
        for token, prob in zip(ids, probs):
            if h3(r, so_far + [token], planted) == 1:
                mass += prob
        out.append(mass)
        planted.append(h3(r, so_far + [block], planted))
        so_far.append(block)
    return out


def embed(r: bytes, message, payload: bytes, seed: bytes):
    """What anyone holding only (pk, r) can do: plant ANY 64 bytes after ANY message."""
    _prompt, ids, probs = toy_model()
    draws = Draws(seed)
    codeword = bits_of(bytes(a ^ b for a, b in zip(h2(r, message), payload)))
    blocks, planted = [], []
    for bit in codeword:
        for _ in range(MAX_ATTEMPTS):
            x = draw_token(draws, ids, probs)
            if h3(r, blocks + [x], planted) == bit:
                break
        else:
            raise SystemExit("embedding exhausted a_max")
        blocks.append(x)
        planted.append(bit)
    return list(message) + blocks


def detect(public: bytes, r: bytes, tokens):
    """Algorithm 6: every start, the message, the bits, unmask, verify. First hit wins."""
    span = MESSAGE_TOKENS + SIGNATURE_BITS * BLOCK_TOKENS
    for start in range(0, len(tokens) - span + 1):
        message = tokens[start:start + MESSAGE_TOKENS]
        blocks, bits = [], []
        for j in range(SIGNATURE_BITS):
            blocks.append(tokens[start + MESSAGE_TOKENS + j])
            bits.append(h3(r, blocks, bits))
        sigma = bytes(a ^ b for a, b in zip(h2(r, message), bytes_of(bits)))
        if verify(public, h1(r, message), sigma):
            return {"verified": True, "start": start}
    return {"verified": False, "start": None}


def plain(seed: bytes, count: int):
    _prompt, ids, probs = toy_model()
    draws = Draws(seed)
    return [draw_token(draws, ids, probs) for _ in range(count)]


def build():
    self_check_ed25519()
    prompt, ids, probs = toy_model()
    name, secret_hex, public_hex, _m, _s = RFC8032_VECTORS[0]
    secret, public = bytes.fromhex(secret_hex), bytes.fromhex(public_hex)
    r = hashlib.sha256(b"token-tell/pdw/fixture/r").digest()
    seed = hashlib.sha256(b"token-tell/pdw/fixture/seed").digest()

    out = watermark(secret, r, seed)
    gadget = out["message"] + out["blocks"]
    text = list(prompt) + gadget

    # A one-token edit inside the signature-carrying blocks: the first block token is
    # replaced by the first vocabulary token that differs from it.
    edited_block = list(text)
    index = len(prompt) + MESSAGE_TOKENS
    edited_block[index] = next(t for t in ids if t != edited_block[index])
    # The same inside the message.
    edited_message = list(text)
    index_m = len(prompt)
    edited_message[index_m] = next(t for t in ids if t != edited_message[index_m])
    # A human sentence appended after the gadget (" This sentence was written by a person.")
    # and the same sentence put in front of it: neither touches the window. GPT-2 ids, with
    # and without the leading space, as the lab's tokenizer encodes them.
    human = [770, 6827, 373, 3194, 416, 257, 1048, 13]
    human_first = [1212, 6827, 373, 3194, 416, 257, 1048, 13]
    appended = text + human
    prefixed = human_first + gadget

    forged_random = embed(r, out["message"],
                          hashlib.sha512(b"token-tell/pdw/fixture/forged-sigma").digest(),
                          hashlib.sha256(b"token-tell/pdw/fixture/forge-seed").digest())
    fresh_message = plain(hashlib.sha256(b"token-tell/pdw/fixture/fresh").digest(),
                          MESSAGE_TOKENS)
    reused_sigma = embed(r, fresh_message, out["sigma"],
                         hashlib.sha256(b"token-tell/pdw/fixture/reuse-seed").digest())
    unmarked = plain(hashlib.sha256(b"token-tell/pdw/fixture/unmarked").digest(),
                     len(gadget))

    cases = {
        "prompt_then_gadget": text,
        "block_token_edited": edited_block,
        "message_token_edited": edited_message,
        "human_sentence_appended": appended,
        "human_sentence_prefixed": prefixed,
        "random_sigma_embedded": forged_random,
        "genuine_sigma_after_new_message": reused_sigma,
        "unmarked_same_length": unmarked,
    }
    detections = {}
    for key, tokens in cases.items():
        result = detect(public, r, tokens)
        detections[key] = {
            "tokens_sha256": hashlib.sha256(enc(tokens)).hexdigest(),
            "token_count": len(tokens),
            "verified": result["verified"],
            "start": result["start"],
        }

    return {
        "what": "independent expected values for the publicly-detectable watermark (Act IX)",
        "implementation_provenance": "INDEPENDENT PYTHON (RFC 8032 section 6 Ed25519, hashlib)",
        "source": "Fairoze et al., Publicly-Detectable Watermarking for Language Models, "
                  "IACR CiC 1(4) 2025, doi:10.62056/ahmpdkp10, Algorithms 2-6",
        "generator": "tools/public_watermark_vectors.py",
        "parameters": {
            "message_tokens": MESSAGE_TOKENS, "signature_bits": SIGNATURE_BITS,
            "block_tokens": BLOCK_TOKENS, "bits_per_block": 1, "max_attempts": MAX_ATTEMPTS,
            "error_correction": "none (Encode is the identity, gamma = 0)",
            "toy_model": "pinned GPT-2 mid_entropy distribution, renormalised, drawn "
                         "independently at every position",
        },
        "key": {"rfc8032_vector": name, "secret_hex": secret_hex, "public_hex": public_hex},
        "r_hex": r.hex(),
        "seed_hex": seed.hex(),
        "prompt_ids": list(prompt),
        "message_ids": out["message"],
        "h1_hex": h1(r, out["message"]).hex(),
        "h2_hex": h2(r, out["message"]).hex(),
        "signature_hex": out["sigma"].hex(),
        "codeword_hex": bytes_of(out["codeword"]).hex(),
        "block_ids": out["blocks"],
        "attempts": out["attempts"],
        "mass_on_one": mass_on_one(r, out["blocks"]),
        "draws_used": out["draws"],
        "gadget_sha256": hashlib.sha256(enc(gadget)).hexdigest(),
        "human_sentence_ids": human,
        "detections": detections,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    text = json.dumps(build(), indent=1) + "\n"
    if args.check:
        if OUTPUT.read_text() != text:
            raise SystemExit(f"{OUTPUT} is out of date; rerun without --check")
        print("public-watermark vectors are current")
        return
    OUTPUT.write_text(text)
    print(f"wrote {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
