def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # Detector rule: a score at or above
    # the threshold means watermarked.
    if score >= threshold:
        return 1
    return 0
