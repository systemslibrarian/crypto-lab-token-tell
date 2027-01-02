# The maths, the divergences, and what this lab could not resolve

Every claim in this file is anchored to a primary source or labelled as this lab's own
construction. Where the paper and the two reference implementations disagree, the
disagreement is recorded rather than blended into a single canonical story.

Sources are cited by short name:

- **Paper** — Dathathri, S., See, A., Ghaisas, S., et al. "Scalable watermarking for
  identifying large language model outputs." *Nature* **634**(8035): 818–823 (2024),
  doi:10.1038/s41586-024-08025-4, plus its Supplementary Information. Accessed
  2026-08-19.
- **Reference** — `google-deepmind/synthid-text` at commit
  `addb4a158143c7c6851a1308f78b89fceed59683` (branch `main`, commit dated 2025-06-13),
  Apache-2.0. Accessed 2026-08-19.
- **Transformers** — Hugging Face `transformers` 5.15.1,
  `SynthIDTextWatermarkLogitsProcessor`. Accessed 2026-08-19.
- **Google docs** — <https://ai.google.dev/responsible/docs/safeguards/synthid>, page
  footer "Last updated 2025-04-09 UTC". Accessed 2026-08-19.

---

## 1. What a g-value is

The Paper defines g by inverse-transform sampling on a pseudorandom function:

> **Definition 4** (g-value). *Given a g-value distribution with cumulative density
> function F_g, a random seed r ∈ R, and integer ℓ ∈ 1, …, m, the layer-ℓ g-value of a
> token x ∈ V is given by:* g_ℓ(x, r) := F_g^{-1}( h(x, ℓ, r) / 2^{n_sec} )

and states that it primarily uses `f_g = Bernoulli(0.5)`, while also exploring
`Uniform[0,1]`. This lab implements the Bernoulli(0.5) case only.

The seed itself is a sliding window over the **previous** H tokens plus the key:

> "for our experiments, we use the sliding window f_r(x_<t, k) ≔ h(x_{t−H}, …, x_{t−1}, k)
> … (we use H = 4)"

**Divergence 1 — one key, or one key per layer.** The Paper has a single watermarking key
`k`, and passes the layer number `ℓ` as an argument to the hash. Both implementations
instead take a *list* of keys, one per layer, and derive depth from `len(keys)`. The
Reference's Bayesian detector makes the identity explicit:
`watermarking_depth=len(logits_processor.keys)`. This lab follows the implementations,
because it is the implementations it is differentially tested against.

**Divergence 2 — `ngram_len` is not `H`.** The Reference's own configuration comment reads
"This corresponds to H=4 context window size in the paper", with `ngram_len = 5`. So
`ngram_len = H + 1`: the context window plus the candidate token.

**Divergence 3 — the g-function itself.** The two implementations do not agree, and this
lab implements both so the disagreement can be measured.

| | Reference @ `addb4a1` | Transformers 5.15.1 |
|---|---|---|
| chain seed | SHA-256 over the packed int64 key array, big-endian, mod 2^63 − 1 | the literal `1` |
| g-value | `((h >> 5) re-hashed 12 times) >> 30 & 1` | `sampling_table[h mod 65536]` |
| sampling table | none — removed in PR #32, merged 2025-06-13 | present, built by a torch RNG |

Both are faithful — to different references. Google's own documentation calls
Transformers "a production-grade implementation of SynthID Text" and the GitHub repository
"a reference implementation". At the versions pinned here, given the same text and the
same keys, they do not read each other's marks; the lab measures this rather than
asserting it.

**Consequence for a single flipped key bit.** Because the Reference hashes the whole key
list into the initialization vector that seeds every chain, flipping one bit of one key
changes every g-value at every layer. Under Transformers, where each key enters only at
its own layer, the same flip costs approximately one layer's worth of evidence. Neither
behaviour is more correct; they are different constructions.

---

## 2. Tournament sampling, and why nothing draws 2^30 candidates

The Paper's Algorithm 2 draws `N^m` candidates and plays a knockout tournament, one key
per layer, "breaking ties randomly" — formally, collecting every competitor attaining the
maximal g-value and sampling uniformly from them.

It then gives the vectorized form, and says plainly which one it runs:

> "**In practice we use the vectorized formulation for our experiments.**"

For `N = 2` and binary g-values that form is Corollary 14:

> p_wm(x_t | p, r, f_g, 2, 1) = p(x_t) · [ 1 + g_1(x_t, r) − p(V_{g_1 = 1}) ]

applied once per layer (Theorem 15). Both implementations implement exactly this, as
`update_scores`.

The two views are the same distribution, which this lab checks by measurement rather than
by citation: `src/watermark/tournament.test.ts` enumerates the single-layer marginal over
all ordered candidate pairs and compares it against the closed form, and samples the
multi-layer bracket and compares the empirical distribution against it.

**Tie-breaking, precisely.** A positional tie-break (always take the left slot) leaves the
distribution unchanged, because the two competitors are independent draws and the slot
carries no information about which token is in it. A token-identity tie-break (always take
the smaller token id) does distort it. The test asserts both.

**Non-distortion, at its stated scope.** The Paper's Theorem 18 states that for two
samples per match, any number of layers, and any g-value distribution, the expected output
distribution over a uniformly random seed equals the model's. Theorem 19 states that
`N > 2` is distortionary. This lab implements `N = 2` and claims nothing about `N > 2`.
The guarantee is an expectation over the seed — not a statement about any fixed seed — and
it is a single-decoding-step statement; the Paper defines stronger sequence-level notions
separately.

---

## 3. The statistic and its null

The score is the Paper's equation (1), with the masking of its Supplementary A.1:

    Score(x) = (1 / (m · |T̂|)) Σ_{t ∈ T̂} Σ_{ℓ=1..m} g_ℓ(x_t, r_t)

where `T̂` excludes the first `H` positions (no full context window) and any position
whose context appeared previously in the sequence.

The Paper states the null expectation directly — "an expected score of 0.5 for
unwatermarked text" — and gives an exact p-value for the Bernoulli(0.5) case:

    p = 1 − CDF_{Binomial(mT, 0.5)}( [Σ_t Σ_ℓ g_{t,ℓ}] − 1 )

which is `P(X ≥ observed sum)` for `X ~ Binomial(mT, 1/2)`. It rests on this sentence:

> "Under the null hypothesis, each g_{t,ℓ} follows the g-value distribution f_g;
> furthermore **if we apply repeated context masking … then the g_{t,ℓ} are
> independent**."

`src/watermark/frequentist.ts` computes that exact tail in log space, because at the
lengths this lab works with the p-value underflows a double and "p = 0" is a claim no
finite experiment supports.

**Why the lab also measures the null.** The independence argument is about the Paper's
idealised construction, in which `h` is assumed to be a pseudorandom function family. Both
implementations use a linear congruential generator, and the Reference's README states
that it "does not provide any guarantees of cryptographic security". So the page computes
the closed form *and* measures the spread empirically — by scoring the same bytes under
many random keys, and by scoring a corpus of unwatermarked texts — and shows the two side
by side rather than asserting agreement.

**Thresholds.** No primary source supplies a numeric threshold. Every threshold in this
lab is its own empirical construction: the top 1% (or 5%) of scores from 48 unwatermarked
texts of the nearest length. The Paper reports detectability the same way and says so:

> "Although some scoring functions allow a precise theoretical guarantee on the
> false-positive rate … in this work we take the empirical approach described above."

**What this lab does not implement.** The Paper's headline results use a learned Bayesian
scoring function (Supplementary A.4), trained on labelled watermarked and unwatermarked
data. Both implementations ship one. This lab implements the mean, because it is the one a
reader can follow end to end, and it says so wherever it prints a number.

### 3a. The population estimate (Act VIII)

Everything above decides about one text. Act VIII decides about none, and estimates a
fraction instead. Two pieces of arithmetic, both from outside the watermarking literature
and both cited on the page:

**Rogan & Gladen (1978)**, *Estimating prevalence from the results of a screening test*,
Am. J. Epidemiol. 107(1):71–76, doi:10.1093/oxfordjournals.aje.a112510. If a corpus is a
fraction π marked, and the detector flags marked documents at rate TPR and unmarked ones
at rate FPR, the observed positive rate is

    p = π · TPR + (1 − π) · FPR   ⟹   π̂ = (p − FPR) / (TPR − FPR)

The denominator is the detector's whole worth as an instrument: a detector whose two rates
coincide measures nothing at any corpus size, and `src/watermark/aggregate.ts` returns no
estimate in that case rather than a large number.

**Wilson (1927)**, *Probable Inference, the Law of Succession, and Statistical Inference*,
JASA 22(158):209–212, doi:10.1080/01621459.1927.10502953. The interval on the flagged
count, before that inversion, is the score interval — the pair of p satisfying
|p̂ − p| = z√(p(1−p)/n) — rather than p̂ ± z√(p̂(1−p̂)/n). At these counts the difference
matters: the normal interval at zero flags is the single point 0, which is certainty
claimed from a sample that saw nothing.

**How the operating point is obtained.** The 48 marked and 48 unmarked pinned texts are
cut into eight 40-token documents each. The first 16 texts of each class calibrate: the
threshold is the ⌊0.05 n⌋-th largest unmarked calibration score, and both rates are then
*measured* at it rather than assumed equal to the rate requested. The remaining 32 texts
of each class are the measurement pool, so no measured document shares a generation with a
calibrating one, and the page also prints both rates as realised on those held-out
documents — the gap between the two pairs is error no interval over the corpus can see.

**What the interval covers.** Sampling error in a corpus of that size, and nothing else.
Not the error in TPR and FPR, which are estimates from 128 documents each. Not the
correlation between eight documents cut from one generation. Not a population unlike this
one: point a calibrated detector at different text and the rates it was calibrated with
are the wrong rates. All three limits are stated in the act and in the limitations list.

**What it is not.** It is not a verdict on any document, and the correction works
precisely because it never has to decide which documents are marked. The page prints the
individual verdicts beside the estimate, counted on the same documents at the same moment,
so the two claims can be compared rather than conflated.

---

### 3b. Public detection (Act IX)

Fairoze et al. (IACR CiC 1(4), 2025, doi:10.62056/ahmpdkp10) replace the keyed statistic
with a signature. With message t (l_m = 16 tokens), σ = Sign_sk(H1(r‖t)) and
c = H2(r‖t) ⊕ σ, block j (one token here) is rejection-sampled until
H3(r ‖ m ‖ x ‖ c_prev) = c_j, where m holds every block token before it and c_prev every
bit before it. Detection takes each start i, recomputes the 512 bits from the tokens after
the message, unmasks with H2 and runs Verify_pk. Nothing in it is statistical: there is no
score, no null and no threshold.

What the paper proves, in its own terms, with this build's parameters substituted:
completeness for any text containing one whole window of l_m + λ_c = 528 tokens (Lemma
3.3, probability 1 − 2^−(λ_c + γ_max) under its entropy assumption); soundness — a text
that verifies and shares no l_m-token window with genuine output is a signature forgery
(Definition 2.9, Lemma 3.4, with the hashes as random oracles); robustness to any edit that
leaves 2 × 528 consecutive tokens intact (Lemma 3.5); and distortion-freeness only when
every block carries enough min-entropy (Lemma 3.2, Claim 1). One token of the toy
distribution carries 2.65 bits of min-entropy, so the last guarantee is not claimed here;
the page measures the per-block imbalance instead.

The robustness arithmetic the page prints is the plain one: deleting each token
independently with probability s leaves a given 528-token window untouched with
probability (1 − s)^528, which is 0.0050 at s = 0.01. Every departure from the paper and
the exact hash inputs are in [decisions-public-detection.md](decisions-public-detection.md).

## 4. Measured results, and what they are results about

All figures below are for this configuration — `ngram_len = 5`, 30 keys,
`context_history_size = 1024`, `N = 2`, GPT-2 at temperature 1.0 and top-k 40 — and for no
other. They were produced by `tools/` and are committed under `src/data/pinned/`.

- Detection rate at a cutoff targeting a 1% false-positive rate rises from roughly 56% at 10 tokens to
  roughly 85% at 150 tokens, and then plateaus.
- At 100 tokens, two of 48 unmarked calibration texts tie at the cutoff. With the
  inclusive comparison, the sample false-positive rate is 4.2%. The population rate is unknown.
- Repeated contexts leave fewer scored positions. Repeating the single token “ library”
  100 times leaves one scored position. Its 16 successes across 30 layers meet the
  length-based cutoff, but an independent fair-coin model gives an upper-tail probability
  of 0.428. The detector shows this disagreement alongside the score.
- Back-translation (English → German → English, Helsinki-NLP opus-mt) degrades the score
  but leaves it above the threshold. Paraphrase (a T5 paraphraser, sentence by sentence)
  takes it to the null. Both transformations are committed with the exact models,
  revisions and parameters that produced them.
- At a threshold placed for a 5% false-positive rate on 40-token documents, the detector
  flags roughly two-thirds of marked documents — weak enough that a single verdict decides
  little — while the corpus-level estimate over 256 documents lands within a point or two
  of the fraction the corpus was built at, with a 95% interval a few points wide. Both
  halves are computed in the browser from the same flags.
- The measured spread of the empirical null runs slightly above the independence
  prediction at short lengths and matches it at long ones. With 48 samples the standard
  deviation itself carries about 10% relative error, so this is suggestive, not settled —
  and where it holds, the exact p-value is optimistic at that length.

---

## 5. Open questions

These are carried rather than guessed. They also appear in
`verification/manifest.yaml`, which is the machine-readable copy.

**OQ-1 · The zero-initialised context history.** Both implementations start the
repeated-context history buffer as zeros, so a context whose int64 hash is exactly 0 would
collide with the empty history and be masked. Probability about 2^-64 per position.
Reproduced faithfully rather than fixed. Unresolved: whether this is intentional.

**OQ-2 · Whether the two implementations are meant to interoperate.** Google's
documentation names both, calling one production-grade and the other a reference. At the
pinned versions they compute different g-values. Unresolved: whether the divergence is
intended, transitional, or an oversight — PR #32 in the Reference changed the g-value
derivation and removed the sampling table, and the change is not described as a
compatibility break in any source consulted.

**OQ-3 · Independence under a non-cryptographic hash.** The exact null depends on the
counted g-values being independent, argued for an idealised PRF. The implementations use
an LCG that the Reference itself declines to call cryptographically secure. Unresolved:
whether the LCG's structure biases the null at any length. The measurement here is
suggestive at short lengths and cannot settle it with 48 samples.

**OQ-4 · Threshold indexing.** This lab's thresholds are indexed by token count; the
evidence is indexed by scored positions, and for a degenerate text these diverge sharply.
Unresolved: what the right index is for a threshold that has to be published in advance of
seeing the text.

**OQ-5 · The mechanism of SynthID for image, audio and video.** The Paper says nothing
about it; a full-text search finds no substantive mention. Google's consumer-facing routes
for those media are issuer-operated and no detector is published. Unresolved by the
sources this lab cites: what the secret actually is for those media. This lab therefore
makes no claim about it beyond the observable access model.

**OQ-6 · Whether any published route allows third-party verification of SynthID-Text.**
Checked as carefully as the available first-party sources allow: the Gemini app
verification covers image, video and audio and requires sign-in; Google opened the
issuer-operated SynthID Detector globally in English in October 2026 for image, video and
audio, and in December added C2PA Content Credentials and partner media; the Google Cloud
Verify AI API is generally available for images. None publishes the detector or makes the
secret configuration independently verifiable. No public third-party route was found.
Should a publicly-verifiable variant ship, the
load-bearing row of Act VII would need revisiting — which is why it is written as a
property of the construction, with the product situation reported separately.
