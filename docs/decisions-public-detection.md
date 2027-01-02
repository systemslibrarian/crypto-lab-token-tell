# Act IX — public detection: specification and decisions

Added 2027-01-01 as an extension of the live lab, from the roadmap row *"Token Tell |
Watermark robustness and public detectability, beside the SynthID detector (watermark
cluster, 289 papers)."* The owner's rule for the panel: use only papers about cryptographic
properties — keys, detection soundness, forgery — not signal processing or machine-learning
robustness. The two sources the act cites meet it: Fairoze et al. (a construction whose
guarantees are soundness by reduction to signature unforgeability, completeness and
robustness in the exact-substring sense) and RFC 8032 (the signature).

## What was read first, so as not to duplicate it

- **Act IV (exhibit 5)** already sweeps truncation, deletion and replacement against the
  keyed detector and pins two model rewrites. Act IX does not add a new attack. It runs
  **the same three edit functions, with the same seeds, strengths and repeat count**,
  against the public detector, and prints the keyed detector beside it on Act IV's own
  pinned sample. To make "the same" literally true the three edits were lifted, unchanged,
  from `src/ui/act4-attacks.ts` into `src/watermark/edits.ts`; Act IV now imports them. A
  unit test re-derives both seed formulas with an independent xorshift32 so the move is
  pinned, and Act IV's claims test still passes.
- **Act VII (exhibit 8)** already states the symmetric-secret / asymmetric-public
  distinction — for SynthID-Text against signatures and C2PA. Act IX does not restate it.
  It builds the third cell Act VII has no column for: a *watermark* that is
  asymmetric-public, and measures what that buys (soundness) and what it costs
  (robustness). Act VII's wording is scoped to SynthID-Text throughout ("SynthID-Text
  detection is symmetric-secret"), so no existing claim became wrong and none was changed.

## The construction, exactly

Source: J. Fairoze, S. Garg, S. Jha, S. Mahloujifar, M. Mahmoody, M. Wang,
"Publicly-Detectable Watermarking for Language Models", IACR Communications in Cryptology
1(4), 2025, doi:10.62056/ahmpdkp10 (also arXiv:2310.18491). Read from the owner's Master
Catalog copy, CL8616. Algorithms 2–6 and Figure 1.

| | this build |
|---|---|
| Signature | Ed25519 (RFC 8032), 64 bytes = 512 bits, WebCrypto in the page |
| Message length l_m | 16 tokens |
| Block length l_c | 1 token; β = 1 bit per block |
| Codeword length λ_c | 512 (Encode is the identity) |
| Window (one gadget) | l_m + l_c·λ_c = 528 tokens |
| a_max | 256 draws per bit; γ_max = 0 |
| Token encoding | each id as a 32-bit big-endian integer, concatenated: `enc(t)` |
| H1(r ‖ t) | SHA-256(`"token-tell/pdw/H1"` ‖ r ‖ enc(t)) — 32 bytes, signed |
| H2(r ‖ t) | SHA-512(`"token-tell/pdw/H2"` ‖ r ‖ enc(t)) — 64-byte pad |
| codeword c | bits of H2 ⊕ σ, most significant bit of each byte first |
| H3(r ‖ m ‖ x ‖ c_prev) | top bit of SHA-256(`"token-tell/pdw/H3"` ‖ r ‖ enc(m ‖ x) ‖ c_prev), c_prev one byte (0/1) per bit already planted |
| r | 32 random bytes, public |
| Toy model | the pinned GPT-2 `mid_entropy` distribution (40 candidates, top-k 40 after "She opened the drawer and found a"), renormalised by a left fold, drawn independently at every position |
| Sampler randomness | u_k = top 53 bits of SHA-256(`"token-tell/pdw/draw"` ‖ seed ‖ uint32_be(k)) / 2^53; token = first index whose running sum exceeds u |
| Detection | for every start i: message = t[i, i+16); bits from t[i+16, i+528); σ' = H2 ⊕ bits; accept iff Ed25519-Verify(pk, H1, σ') |

### Departures from the paper, each stated on the page

1. **Ed25519, not BLS.** The paper's implementation uses BLS; Ed25519 is in WebCrypto,
   has RFC 8032's published vectors, and needs no new dependency. It costs 512 bits rather
   than BLS's shorter signature, which is why the window is 528 tokens.
2. **No error-correcting code (γ = 0).** A block whose 40 candidates cannot reach its bit in
   256 draws stops the generation with a named error. This is a fail-closed path with its
   own unit test and mutation. At this toy scale it did not fire in any run observed; the
   fixture's worst block took 10 draws (mean 2.16).
3. **Two lengths.** Figure 1 names l_m and l_c separately; Algorithms 4–6 use one l. This
   build keeps them separate so one token carries one bit.
4. **Block indexing.** Algorithm 6 line 6 reads block j from i + l + 1 + j·l, which is one
   token after where Algorithm 4 appended it. This build reads blocks where they were
   written (i + l_m + j). Recorded rather than silently "fixed" in the paper's notation.
5. **The model is a stationary toy.** One token of min-entropy 2.65 bits per block is far
   below what the paper's distortion-freeness argument assumes, so the page measures and
   prints the per-block imbalance (mean |P(hash bit = 1) − ½|: 0.098 on the fixture, about
   0.09 on the page runs seen) rather than claiming distortion-freeness. The per-block
   masses are part of the Python vectors and must match exactly.

## Expected values (KATs)

- **Ed25519:** RFC 8032 §7.1 TEST 1, TEST 2, TEST 3 and TEST SHA(abc), copied from the RFC
  text at rfc-editor.org into `src/watermark/public/public-watermark.test.ts`. WebCrypto
  must sign each to the RFC's signature and verify it.
- **The embedding has no published vectors.** `tools/public_watermark_vectors.py` is an
  independent implementation — Python stdlib only, with the RFC 8032 §6 Ed25519
  illustration (self-checked against the four §7.1 vectors before it runs) — that writes
  `src/data/pinned/public-watermark-vectors.json`: the fixture message, H1, H2, signature,
  codeword, every planted block, the draw count per block, the total draws, the
  per-block probability mass on hash bit 1, and the
  detection verdict and window start for eight cases (the clean text, a block token
  edited, a message token edited, a human sentence appended, one prefixed, a random payload
  planted, the genuine signature behind a new message, and an unmarked text). The unit
  suite requires the TypeScript to reproduce all of it. `npm run vectors:public` (and CI)
  fails if the JSON is stale. The fixture key is RFC 8032 TEST 1's secret key.
- **Existing pinned distributions are unchanged**; the toy model reads the committed
  `distributions.json`.

## The scoped negative claim, and why this one

Brief's candidate: "a text that passes the public detector ... was produced by someone
holding the signing key, yet the same statement pasted by a human after a trivial edit no
longer verifies." Checked before use, and narrowed in two places:

- "Produced by someone holding the signing key" is too strong: the soundness definition
  (Def. 2.9) explicitly excludes texts that overlap genuine output, and anyone can copy a
  genuine window. The page says "came from whoever holds the signing key — or were copied
  from that output".
- "After a trivial edit no longer verifies" is true only for an edit *inside* the window.
  An edit outside it — a whole human sentence appended — verifies with every check green.

So the claim shipped is: **the signature covers one window of exactly 528 tokens and
nothing else; a human sentence appended to it verifies with every check green, while one
word changed inside it fails; public detection proves provenance of exact tokens, not who
wrote the surrounding text, and not that it is true.** The fixture is reachable from the UI
(*Append a human sentence*, *Change one word inside the window*), the three enforced checks
carry `data-enforced="true"`, the limitation text never folds, and
`e2e/claims.spec.ts` asserts all of it and re-derives both verdicts with node:crypto.

## What the measurements showed (recorded, not promised)

- Both forgers, given what their detector needs: the SynthID key holder's greedy spoof (no
  model draws) scored 0.697 mean g over 203 scored positions against a 1%-FPR threshold of
  0.514 and was accepted; 0 of 9 public-key forgeries (8 random payloads, 1 genuine
  signature behind a one-word-different message) verified; the verbatim copied window
  verified, as Def. 2.9 allows.
- False positives: 0 of 64 unmarked toy texts, 512 windows examined.
- Robustness: at every Act IV strength from 1% up, the public detector verified 0 of the
  runs; the keyed detector stayed above its threshold on all 11 runs per strength up to 25%.
  For deletion the chance a 528-token window is untouched is (1 − s)^528: 0.50% at 1%.

## Page integration

- Act IX is `data-depth="lab"` (Full lab only), strip cell 10; Reference and Challenge
  move to 11 and 12. Twelve cells fill the 6-column and 3-column strip grids exactly, so
  the rule that stretched the eleventh cell was removed.
- Its renderer is the only one that returns a promise (key generation, signing and the
  first detection are asynchronous). `src/main.ts` runs it LAST in the render pass so the
  short route is complete first, does not await it inside the pass, and repeats the
  landing jump once it settles if the reader has not scrolled. Awaiting it inside the pass
  was tried first and moved the landing of a cold `?mode=demo#act-7` by the duration of
  the generation, which the visual suite caught (the heading landed 6,772 px above the
  viewport at 768 px wide).
- The per-block imbalance measurement (40 probes per block) is a separate pass that yields
  every 64 blocks; before the split, generation was one ~150–200 ms task.

## Tests and mutations

- Unit: 23 tests in `src/watermark/public/public-watermark.test.ts`.
- Claims: five Act IX tests in `e2e/claims.spec.ts`, each re-deriving from the raw JSON
  the page prints (`#act9-raw`) with node:crypto, and the robustness test re-deriving the
  public column from Act IV's seeds with its own xorshift32.
- Mutations: `mutations/check-public-watermark.mjs`, a second runner beside the Challenge's,
  built on the same discipline (unique anchors, typecheck + build, bundle must move, named
  owner test must fail, restoration checked). A separate file rather than an edit to
  `check-student-challenge.mjs`, whose evidence pins its own runner hash and which is
  scoped to one source file. Evidence: `docs/evidence/public-watermark-mutations.json`.

## The load-time focus jump (fixed 2027-01-02)

Act IX renders last, and its arrival run (key generation, planting, then the first
detection, which is a second guarded run nested inside the first) finishes about a second
after load. `restoreFocus` in `src/ui/busy.ts` took the element that held focus when each
run began as the place to return to. A reader who pressed the Demo / Full lab switch in that
second and then followed a link (which leaves focus on `<body>`) had focus handed back to the
switch when the nested detection ended, without `preventScroll`: the page scrolled to the top
and the exhibit strip rewrote the address to `#hero-experiment`. The catalog's live Challenge
check saw it in 3 of 11 tries (CHALLENGE-ANCHOR).

The fix: `runGuarded` takes `startedBy`. Left out, it is whatever held focus when the run began,
as before; `null` says no reader action started the run, and the guard then never moves focus.
Act IX's arrival run and the detection it starts pass `null`, and so do the other render-time
runs (Act V's arrival signing and the tampered or stripped state a link asks for, Act VI's
arrival signing, Act VII's arrival re-run). Presses keep their behaviour: the Detect button,
the act resets and every other control still get focus back. A restored control is focused
with `preventScroll: true`; only a failure notice's Try again button is still scrolled into view.

Tests: `src/ui/busy.test.ts` (four cases, including the nested render-time run) and
`e2e/claims.spec.ts` "Act IX's arrival run does not move focus, the page or the address when it
ends", which parks Act IX's Ed25519 key generation and first verification with an init script so
the race happens every time, presses Full lab, follows a link to the Challenge, releases the run
and asserts focus, address and landing. It fails against the previous source (focus went back to
the switch). Two mutations in `mutations/check-public-watermark.mjs` (which now also runs
`src/ui/busy.test.ts`) reintroduce the unconditional restore and the scrolling focus; both are
killed.

## Not done, on purpose or for lack of scope

- The verification manifest (`verification/claims.mjs`, `manifest.yaml`) and the
  independent verifier were **not** extended to Act IX. Its independent re-derivation lives
  in the Python vectors and the node:crypto claims tests instead. Adding MATH_CORE entries
  for `src/watermark/public/*` and verifier checks is a follow-up.
- No error-correcting code, no multiple gadgets per text, no distortion-freeness claim.
- Christ–Gunn–Zamir and Zhang et al. ("Watermarks in the Sand") were considered and not
  cited by this act: the panel demonstrates neither paper's construction or theorem, and
  the rule is to cite only what is used. Christ–Gunn–Zamir remains cited by Act III.
