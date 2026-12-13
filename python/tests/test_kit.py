import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from labkit.game import FIXTURE, GameError, TokenGame
from solutions.constant_control import adversary as constant
from solutions.threshold_detector import adversary as threshold

class KitTests(unittest.TestCase):
    def test_fixture_schema_and_browser_copy(self):
        raw = json.loads((ROOT / "fixtures" / "vectors.json").read_text(encoding="utf-8"))
        self.assertEqual(raw, FIXTURE)
        self.assertEqual(FIXTURE["threshold"], 0.515026455026455)
        self.assertEqual(FIXTURE["token_count"], 320)
        for prefix in ("unmarked", "marked"):
            self.assertEqual(len(FIXTURE[f"{prefix}_scores"]), 48)
            self.assertEqual(len(FIXTURE[f"{prefix}_scored_positions"]), 48)

    def test_exact_threshold_and_constant_outcomes(self):
        known = constant_wins = 0
        for bit in (0, 1):
            for index in range(48):
                known_game = TokenGame(bit, index)
                known += int(known_game.finish(threshold(known_game)))
                control_game = TokenGame(bit, index)
                constant_wins += int(control_game.finish(constant(control_game)))
        self.assertEqual(known, 88)
        self.assertEqual(constant_wins, 48)

    def test_public_oracle_shape_and_sticky_failures(self):
        game = TokenGame(1, 47)
        sample = game.sample()
        self.assertEqual(set(sample), {"score", "threshold", "scored_positions", "token_count", "edit_preset"})
        self.assertNotIn("bit", sample)
        self.assertNotIn("index", sample)
        with self.assertRaisesRegex(GameError, "once"):
            game.sample()
        with self.assertRaisesRegex(GameError, "once"):
            game.finish(1)

    def test_argument_types_fixtures_and_closed_state_fail_closed(self):
        argument = TokenGame(0, 0)
        with self.assertRaisesRegex(GameError, "no argument"):
            argument.sample(None)
        for answer in (True, False, -1, 2, "0", None):
            with self.assertRaisesRegex(GameError, "integer 0 or 1"):
                TokenGame(0, 0).finish(answer)
        with self.assertRaisesRegex(GameError, "bit"):
            TokenGame(True, 0)
        with self.assertRaisesRegex(GameError, "index"):
            TokenGame(0, 48)
        closed = TokenGame(0, 0)
        closed.finish(0)
        with self.assertRaisesRegex(GameError, "already closed"):
            closed.sample()

    def test_cli_runs_the_known_solution(self):
        result = subprocess.run(
            [sys.executable, "run_game.py", "solutions/threshold_detector.py", "--trials", "8"],
            cwd=ROOT, check=True, capture_output=True, text=True,
        )
        self.assertIn("correct classes", result.stdout)
        self.assertIn("signed advantage", result.stdout)

if __name__ == "__main__":
    unittest.main()
