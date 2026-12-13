# Token Tell Python kit

This dependency-free kit mirrors the browser Challenge's pinned no-edit score game. The browser is authoritative: it selects one of the committed 320-token passages and recomputes the score with the lab's existing DeepMind-reference implementation. The kit carries the independently checked public score and scored-position fixtures so the same game is convenient to repeat at home.

Run the threshold solution:

```bash
python3 run_game.py solutions/threshold_detector.py --trials 960
```

Run the constant half-baseline control:

```bash
python3 run_game.py solutions/constant_control.py --trials 960
```

Write `def adversary(oracle) -> int:` returning exact integer `0` for the unmarked class or `1` for the configured watermarked class. `oracle.sample()` takes no argument, may be called once, and returns `score`, `threshold`, `scored_positions`, `token_count`, and the literal `edit_preset` `"none"`. Invalid calls and failures are sticky.

Across the complete paired fixture, the threshold rule is right on 88 of 96 samples: success 11/12 and signed advantage 5/6. A constant answer is right on 48 of 96. Random runs sample with replacement and therefore fluctuate around those exact rates.

The browser and native runner provide `hex`, `bytes`, `xor`, `blocks`, `concat`, `equal`, and `complement`. No hidden class, corpus index, key, or random state is written to files or share links.
