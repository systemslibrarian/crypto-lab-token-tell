"""Fixture-backed copy of the Token Tell no-edit Challenge game, for practice at home.

The page is the reference: it recomputes every score with the lab's own detector. This
kit reads the same 96 scores from fixtures/vectors.json and applies the same rules.
"""

import json
import secrets
from pathlib import Path

FIXTURE = json.loads((Path(__file__).parents[1] / "fixtures" / "vectors.json").read_text(encoding="utf-8"))
SAMPLES_PER_CLASS = 48
CLASS_NAMES = ("unmarked", "watermarked")


class GameError(Exception):
    """A broken game rule. The first one ends the game."""


class Outcome:
    """The result of one game, with the same title and detail as on the page."""

    def __init__(self, won, title, detail):
        self.won, self.title, self.detail = won, title, detail

    def __bool__(self):
        return self.won


def _is_no_argument(arguments):
    # The page receives oracle.sample() as [] and oracle.sample(None) as null:
    # both mean "no argument". Anything else is an argument.
    value = arguments[0] if len(arguments) == 1 else list(arguments)
    return value is None or (isinstance(value, (list, tuple)) and len(value) == 0)


class TokenGame:
    def __init__(self, bit=None, index=None):
        bit = secrets.randbits(1) if bit is None else bit
        if type(bit) is not int or bit not in (0, 1):
            raise GameError("The fixture bit must be 0 or 1.")
        index = secrets.randbelow(SAMPLES_PER_CLASS) if index is None else index
        if type(index) is not int or not 0 <= index < SAMPLES_PER_CLASS:
            raise GameError("The fixture index must be between 0 and 47.")
        prefix = "unmarked" if bit == 0 else "marked"
        self._bit = bit
        self._index = index
        self._score = FIXTURE[f"{prefix}_scores"][index]
        self._calls = 0
        self._closed = False
        self._failure = None

    def _fail(self, error):
        if self._failure is None:
            self._failure = error if isinstance(error, GameError) else GameError(str(error))
        raise self._failure

    def _open(self):
        if self._failure is not None:
            raise self._failure
        if self._closed:
            raise GameError("This game is already closed.")

    def sample(self, *arguments):
        """Return the score, the threshold, the token count and the edit preset. Once per game."""
        self._open()
        if not _is_no_argument(arguments):
            self._fail(GameError("sample takes no argument."))
        if self._calls >= 1:
            self._fail(GameError("sample may be called once."))
        self._calls += 1
        return {
            "score": self._score,
            "threshold": FIXTURE["threshold"],
            "token_count": FIXTURE["token_count"],
            "edit_preset": FIXTURE["edit_preset"],
        }

    def finish(self, answer):
        self._open()
        if type(answer) is not int or answer not in (0, 1):
            self._fail(GameError("Return exactly integer 0 or 1."))
        self._closed = True
        won = answer == self._bit
        return Outcome(
            won,
            "Correct text class" if won else "Incorrect text class",
            f"You answered {answer}. This game used class {self._bit} ({CLASS_NAMES[self._bit]}).",
        )
