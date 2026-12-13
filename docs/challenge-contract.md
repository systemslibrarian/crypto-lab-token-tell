# Token Tell Challenge contract

## Objective and checker

The student implements `def adversary(oracle) -> int:` and returns exact integer `0` for an unmarked pinned passage or `1` for a passage generated with the lab's configured SynthID-Text watermark. Booleans and all other values are invalid. A trial succeeds exactly when the returned bit equals the fair hidden class.

`sample()` takes no argument and may be called once. It returns a copied record with the mean g-value score, public threshold, scored-position count, token count, and the literal no-edit preset. The method never returns the hidden class, corpus index, token IDs, watermark keys, or mutable internal state. Invalid or repeated calls are sticky failures; a finished game is closed.

## Sampling and measurement

Each trial independently samples a fair class and then selects uniformly from the forty-eight committed 320-token samples in that class. The browser recomputes the selected score with the lab's existing DeepMind-reference scorer and rejects any disagreement with the pinned corpus. The configuration, key, threshold, corpus, and no-edit preset stay fixed. A new Run creates fresh games and a new immutable run identifier.

The metric is success probability. Signed distinguishing advantage is `2 * success - 1`; Wilson's score interval is used for sampled success and transformed linearly for advantage. Exhaustively over the paired 96-sample corpus, the threshold rule has 41 true positives and 47 true negatives: 88/96 = 11/12 success and 5/6 signed advantage. A constant-zero control succeeds on exactly 48/96 = 1/2. Independent browser runs fluctuate around the exact corpus rate because samples are drawn with replacement.

Only the no-edit preset is in this Challenge. Adding an edit scenario requires separately pinned transformed pools and its own confusion matrix; it is not inferred from the current data. The result describes this corpus, implementation, watermark configuration, key and threshold. It neither authenticates a commercial watermark nor decides whether arbitrary text was written by AI.

## Sources

- Catalog CL18617, doi:10.1038/s41586-024-08025-4: detector, tournament sampling and mean-score construction.
- Catalog ARX-2306.04634v4, doi:10.48550/arXiv.2306.04634: reliability and attack-scope boundary.
- Catalog CL9590, <https://eprint.iacr.org/2023/763>: computational watermark definitions and limits.
