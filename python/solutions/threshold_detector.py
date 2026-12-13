def adversary(oracle) -> int:
    sample = oracle.sample()
    return 1 if sample["score"] >= sample["threshold"] else 0
