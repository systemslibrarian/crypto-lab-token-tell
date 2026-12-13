"""Fixture-backed mirror of the Token Tell no-edit Challenge game."""

import json
import secrets
from pathlib import Path

FIXTURE = json.loads((Path(__file__).parents[1] / "fixtures" / "vectors.json").read_text(encoding="utf-8"))

class GameError(Exception):
    """A fail-closed game contract violation."""

class TokenGame:
    def __init__(self, bit=None, index=None):
        self.bit = secrets.randbits(1) if bit is None else bit
        if type(self.bit) is not int or self.bit not in (0, 1):
            raise GameError("The fixture bit must be 0 or 1.")
        self.index = secrets.randbelow(48) if index is None else index
        if type(self.index) is not int or not 0 <= self.index < 48:
            raise GameError("The fixture index must be between 0 and 47.")
        prefix = "unmarked" if self.bit == 0 else "marked"
        self.score = FIXTURE[f"{prefix}_scores"][self.index]
        self.scored_positions = FIXTURE[f"{prefix}_scored_positions"][self.index]
        self.calls = 0
        self.closed = False
        self.failure = None

    def _fail(self, error):
        if self.failure is None:
            self.failure = error if isinstance(error, GameError) else GameError(str(error))
        raise self.failure

    def _open(self):
        if self.failure is not None:
            raise self.failure
        if self.closed:
            raise GameError("This game is already closed.")

    def sample(self, *arguments):
        self._open()
        try:
            if arguments:
                raise GameError("sample takes no argument.")
            if self.calls >= 1:
                raise GameError("sample may be called once.")
            self.calls += 1
            return {
                "score": self.score,
                "threshold": FIXTURE["threshold"],
                "scored_positions": self.scored_positions,
                "token_count": FIXTURE["token_count"],
                "edit_preset": FIXTURE["edit_preset"],
            }
        except Exception as error:
            self._fail(error)

    def finish(self, answer):
        self._open()
        if type(answer) is not int or answer not in (0, 1):
            self._fail(GameError("Return exactly integer 0 or 1."))
        self.closed = True
        return answer == self.bit
