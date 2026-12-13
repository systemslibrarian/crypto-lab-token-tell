def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # TODO: classify the score as unmarked (0) or marked (1).
    _ = (score, threshold)
    return 0
