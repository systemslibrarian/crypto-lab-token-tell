# Token Tell Python kit

This kit runs the same game as the Challenge on the Token Tell page, on your own computer.
It needs Python 3.10 or newer and nothing else.

## Start here

```bash
python3 run_game.py starters/detector.py
```

Open `starters/detector.py`, finish the line marked `# TODO`, and run it again.
`run_game.py` plays 96 fresh games by default (`--trials` chooses another number, up to
10,000) and prints how many your program got right.

## The exercise

Write `def adversary(oracle) -> int:`.

- In each game the lab flips a fair coin to choose the class: 0 means an **unmarked**
  passage, 1 means a **watermarked** passage, written with this lab's watermark key. Then it
  picks one of the 48 stored passages of that class at random. Every passage has 320
  tokens and none was edited.
- `oracle.sample()` takes no argument and works once per game. It returns a dictionary:
  - `score`: the detector's mean g-value for the passage (a number near 0.5 for unmarked
    text, higher for watermarked text),
  - `threshold`: the detector's threshold, `0.515026455026455`,
  - `token_count`: `320`,
  - `edit_preset`: `"none"`.
- Return `0` (unmarked) or `1` (watermarked). `True` and `False` count as 1 and 0, as on the
  page.

A second `sample()` call, an argument to `sample()`, any other answer, an error in your
program or a game that takes more than 4 seconds stops the run, even if your program
catches the error. The page does the same.

## How to win

A game is won when your answer is the true class. Success rate is the share of games you
win; signed advantage is 2 × success rate − 1 (0 is no better than a coin flip, 1 is always
right). Over all 96 stored passages, the rule "score ≥ threshold" is right 88 times:
success 11/12 and advantage 5/6. Always answering 0 is right exactly half the time. A run
of random games lands near these numbers, not exactly on them.

The game does not show how many positions of a passage were scored. Many watermarked
passages in this corpus repeat the same few words, so that count alone would separate the
classes without the score. The 96 scores are public (they are in `fixtures/vectors.json`),
so a program that memorizes them is almost always right. Neither shortcut is a detector:
both measure this small corpus, not the watermark.

## What is in the kit

- `run_game.py`: plays fresh games and prints the success rate, the signed advantage and
  95% Wilson intervals, as the page does. As on the page, your program runs in a separate
  Python process and gets only `oracle.sample()`; the hidden class stays in the game's
  process. What your program prints appears in the terminal.
- `oracle.py` and `labkit/game.py`: the game. The page recomputes each score with the lab's
  own detector; the kit reads the same 96 scores from `fixtures/vectors.json`.
- `starters/detector.py`: the starting program shown on the page.
- `solutions/threshold_detector.py`: the worked solution. `solutions/constant_control.py`:
  the control, which always answers 0.
- `labkit/helpers.py`: the helpers that the page also puts in scope (`hex`, `xor`, `blocks`,
  `concat`, `equal`, `complement`, `fill`). This game does not need them.
- `tests/`: the kit's own tests: `python3 -m unittest discover -s tests -v`.
