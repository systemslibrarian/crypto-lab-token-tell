# The control: the same call, but the answer ignores the score.
def adversary(oracle) -> int:
    oracle.sample()
    return 0
