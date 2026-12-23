import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import run_game
from labkit import helpers
from labkit.game import FIXTURE, GameError, TokenGame
from solutions.constant_control import adversary as constant
from solutions.threshold_detector import adversary as threshold

SHARED_HELPERS = ROOT.parent / "node_modules" / "crypto-lab-hidden-bit" / "python" / "labkit" / "helpers.py"


def program(source):
    namespace = {}
    exec(source, namespace)
    return namespace["adversary"]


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
                known += int(known_game.finish(threshold(known_game)).won)
                control_game = TokenGame(bit, index)
                constant_wins += int(control_game.finish(constant(control_game)).won)
        self.assertEqual(known, 88)
        self.assertEqual(constant_wins, 48)

    def test_public_oracle_shape_and_sticky_failures(self):
        game = TokenGame(1, 47)
        sample = game.sample()
        # Exactly these four fields: the scored-position count would separate the classes
        # through repetition in this corpus, without the score and without the key.
        self.assertEqual(set(sample), {"score", "threshold", "token_count", "edit_preset"})
        self.assertEqual(sample["score"], FIXTURE["marked_scores"][47])
        with self.assertRaisesRegex(GameError, "once"):
            game.sample()
        with self.assertRaisesRegex(GameError, "once"):
            game.finish(1)

    def test_no_argument_forms_match_the_page(self):
        # The page receives sample() as [] and sample(None) as null, and accepts both.
        for arguments in ((), (None,), ([],), ((),)):
            self.assertEqual(TokenGame(0, 0).sample(*arguments)["edit_preset"], "none")
        for arguments in ((0,), (False,), ("",), ([None],), (None, None), ({},), (b"",)):
            with self.assertRaisesRegex(GameError, "no argument"):
                TokenGame(0, 0).sample(*arguments)

    def test_argument_types_fixtures_and_closed_state_fail_closed(self):
        argument = TokenGame(0, 0)
        with self.assertRaisesRegex(GameError, "no argument"):
            argument.sample("please")
        with self.assertRaisesRegex(GameError, "no argument"):
            argument.sample()
        for answer in (True, False, -1, 2, "0", None, 1.0):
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

    def test_outcome_titles_and_details_match_the_page(self):
        right = TokenGame(1, 0).finish(1)
        self.assertEqual((right.won, right.title, right.detail),
                         (True, "Correct text class", "You answered 1. This game used class 1 (watermarked)."))
        wrong = TokenGame(0, 0).finish(1)
        self.assertEqual((wrong.won, wrong.title, wrong.detail),
                         (False, "Incorrect text class", "You answered 1. This game used class 0 (unmarked)."))

    def test_fresh_games_draw_both_classes_and_many_passages(self):
        seen = {(game._bit, game._index) for game in (TokenGame() for _ in range(600))}
        self.assertEqual({bit for bit, _ in seen}, {0, 1})
        self.assertGreater(len(seen), 60)


def search_for_game(namespace_frames=True):
    """Look for the game itself: a TokenGame object, or any object with the game's private fields."""
    import gc
    import sys as _sys
    for obj in gc.get_objects():
        if type(obj).__name__ == "TokenGame":
            return True
        if isinstance(obj, dict) and isinstance(obj.get("_bit"), int) and isinstance(obj.get("_score"), float):
            return True
    frame = _sys._getframe(1) if namespace_frames else None
    while frame is not None:
        if any(type(value).__name__ == "TokenGame" for value in frame.f_locals.values()):
            return True
        frame = frame.f_back
    return False


SEARCH_PROGRAM = (
    "import gc, sys\n"
    "def adversary(oracle) -> int:\n"
    "    oracle.sample()\n"
    "    for obj in gc.get_objects():\n"
    "        if type(obj).__name__ == 'TokenGame':\n"
    "            raise RuntimeError('game object found')\n"
    "        if isinstance(obj, dict) and isinstance(obj.get('_bit'), int) and isinstance(obj.get('_score'), float):\n"
    "            raise RuntimeError('game fields found')\n"
    "    frame = sys._getframe(1)\n"
    "    while frame is not None:\n"
    "        if any(type(v).__name__ == 'TokenGame' for v in frame.f_locals.values()):\n"
    "            raise RuntimeError('game in a frame')\n"
    "        frame = frame.f_back\n"
    "    for cell in (getattr(oracle.sample, '__closure__', None) or ()):\n"
    "        if type(cell.cell_contents).__name__ == 'TokenGame':\n"
    "            raise RuntimeError('game in a closure')\n"
    "    return 0\n"
)


def run_source(source, games=1, time_limit=run_game.TIME_LIMIT):
    """Play `games` fresh games with this program and return their outcomes."""
    with run_game.Runner(source, time_limit=time_limit) as runner:
        return [runner.play(TokenGame()) for _ in range(games)]


class RunnerTests(unittest.TestCase):
    def test_oracle_offers_only_sample(self):
        outcomes = run_source(
            "def adversary(oracle) -> int:\n"
            "    assert dir(oracle) == ['sample'], dir(oracle)\n"
            "    for name in ('finish', '_bit', '_index', '_score', 'bit', 'index', 'score'):\n"
            "        try:\n            getattr(oracle, name)\n        except AttributeError:\n            pass\n"
            "        else:\n            raise RuntimeError(name)\n"
            "    try:\n        oracle.extra = 1\n    except AttributeError:\n        pass\n"
            "    else:\n        raise RuntimeError('oracle is writable')\n"
            "    return 0\n"
        )
        self.assertEqual(len(outcomes), 1)

    def test_reading_the_class_from_the_oracle_cannot_win(self):
        with self.assertRaisesRegex(run_game.GameStopped, "no method '_bit'"):
            run_source("def adversary(oracle) -> int:\n    oracle.sample()\n    return oracle._bit\n")

    def test_the_game_is_not_in_the_program_process(self):
        # The search finds a game that lives in the same process ...
        game = TokenGame(1, 0)
        self.assertTrue(search_for_game())
        del game
        # ... and finds nothing from inside the program's own process.
        self.assertEqual(len(run_source(SEARCH_PROGRAM, games=3)), 3)

    def test_a_caught_error_still_ends_the_game(self):
        for source, message in (
            ("def adversary(oracle) -> int:\n"
             "    try:\n        oracle.sample('x')\n    except Exception:\n        pass\n"
             "    s = oracle.sample()\n    return 1 if s['score'] >= s['threshold'] else 0\n", "no argument"),
            ("def adversary(oracle) -> int:\n"
             "    s = oracle.sample()\n    try:\n        oracle.sample()\n    except Exception:\n        pass\n"
             "    return 1 if s['score'] >= s['threshold'] else 0\n", "once"),
            ("def adversary(oracle) -> int:\n"
             "    try:\n        oracle.sample(2 ** 60)\n    except Exception:\n        pass\n"
             "    return 1\n", "too large to send"),
        ):
            with self.assertRaisesRegex(run_game.GameStopped, message):
                run_source(source)

    def test_no_argument_forms_reach_the_game_as_on_the_page(self):
        for call in ("oracle.sample()", "oracle.sample(None)", "oracle.sample([])", "oracle.sample(())"):
            self.assertEqual(len(run_source(f"def adversary(oracle) -> int:\n    {call}\n    return 0\n")), 1)
        for call in ("oracle.sample(0)", "oracle.sample(None, None)", "oracle.sample([None])", "oracle.sample(b'')"):
            with self.assertRaisesRegex(run_game.GameStopped, "no argument"):
                run_source(f"def adversary(oracle) -> int:\n    {call}\n    return 0\n")

    def test_answers_are_checked_as_on_the_page(self):
        self.assertEqual(len(run_source("def adversary(oracle) -> int:\n    oracle.sample()\n    return True\n")), 1)
        self.assertEqual(len(run_source("def adversary(oracle) -> int:\n    return False\n")), 1)
        for answer in ("2", "-1", "1.0", "'1'", "[1]"):
            with self.assertRaisesRegex(run_game.GameStopped, "must return the number 0 or 1"):
                run_source(f"def adversary(oracle) -> int:\n    return {answer}\n")
        with self.assertRaisesRegex(run_game.GameStopped, "without returning anything"):
            run_source("def adversary(oracle) -> int:\n    oracle.sample()\n")
        with self.assertRaisesRegex(run_game.GameStopped, "Line 3: KeyError: 'scored_positions'"):
            run_source("def adversary(oracle) -> int:\n    s = oracle.sample()\n    return 1 if s['scored_positions'] < 176 else 0\n")

    def test_fresh_program_state_and_time_limit(self):
        # Each game runs the program from a fresh start, and a slow game stops the run.
        outcomes = run_source(
            "def adversary(oracle) -> int:\n"
            "    assert 'mark' not in globals(), 'state from an earlier game'\n"
            "    globals()['mark'] = 1\n    return 0\n", games=3)
        self.assertEqual(len(outcomes), 3)
        with self.assertRaisesRegex(run_game.GameStopped, "longer than 0.5 seconds"):
            run_source("def adversary(oracle) -> int:\n    while True:\n        pass\n", time_limit=0.5)

    def test_program_length_limit_matches_the_page(self):
        with self.assertRaisesRegex(run_game.GameStopped, "1–16,000 characters"):
            run_game.Runner("def adversary(oracle) -> int:\n    return 0\n" + "#" * 16_000)
        with self.assertRaisesRegex(run_game.GameStopped, "1–16,000 characters"):
            run_game.Runner("")

    def test_wilson_interval_matches_the_page(self):
        low, high = run_game.wilson(88, 96)
        # The page shows "Wilson 95% interval for advantage: 0.6882 to 0.9143" for 88 of 96.
        self.assertEqual((f"{2 * low - 1:.4f}", f"{2 * high - 1:.4f}"), ("0.6882", "0.9143"))

    def test_helpers_are_the_page_helpers(self):
        self.assertEqual(helpers.hex("00ff"), b"\x00\xff")
        self.assertEqual(helpers.fill(2, 1), b"\x01\x01")
        self.assertNotIn("bytes", helpers.__all__)
        if SHARED_HELPERS.exists():
            self.assertEqual((ROOT / "labkit" / "helpers.py").read_text(encoding="utf-8"),
                             SHARED_HELPERS.read_text(encoding="utf-8"))

    def test_cli_runs_the_known_solution(self):
        result = subprocess.run(
            [sys.executable, "run_game.py", "solutions/threshold_detector.py", "--trials", "8"],
            cwd=ROOT, check=True, capture_output=True, text=True,
        )
        self.assertIn("correct classes", result.stdout)
        self.assertIn("signed advantage", result.stdout)

    def test_cli_stops_on_the_first_broken_rule(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "positions.py"
            path.write_text("def adversary(oracle) -> int:\n    s = oracle.sample()\n    return 1 if s['scored_positions'] < 176 else 0\n", encoding="utf-8")
            result = subprocess.run(
                [sys.executable, "run_game.py", str(path), "--trials", "5"],
                cwd=ROOT, capture_output=True, text=True,
            )
        self.assertEqual(result.returncode, 1)
        self.assertIn("game 1: the run stopped: Line 3: KeyError: 'scored_positions'", result.stdout)
        self.assertNotIn("Traceback", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
