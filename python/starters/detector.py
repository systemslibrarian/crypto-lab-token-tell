def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # TODO: return 0 for unmarked or
    # 1 for watermarked.
    return 0
