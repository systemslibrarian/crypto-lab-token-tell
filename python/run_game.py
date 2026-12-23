#!/usr/bin/env python3
"""Run your Token Tell program against fresh games on your own computer and count the wins.

    python3 run_game.py starters/detector.py
    python3 run_game.py solutions/threshold_detector.py --trials 960

Each game flips a fair coin for the class (0 = unmarked, 1 = watermarked) and picks one of
the 48 stored passages of that class. As on the page, your program runs in a separate
Python process. It gets an `oracle` with one method, sample(), and nothing else: the
hidden class stays in this process. Each game may take at most 4 seconds. The first
broken rule stops the run, even when your program catches the error, and it is never
counted as a loss.
"""

import argparse
import json
import math
import os
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
TIME_LIMIT = 4.0           # seconds per game, as on the page
START_LIMIT = 60.0         # seconds for the separate Python process to start
MAX_SOURCE_LENGTH = 16_000  # characters, as on the page
MAX_TRIALS = 10_000


# ─── the separate process that runs your program ────────────────────────────

def child_main():
    """Run the program once per game and talk to the game only through JSON lines."""
    import inspect
    import io
    import traceback

    from labkit import helpers

    # Protocol lines use copies of the original stdin and stdout. Your print() goes to
    # the terminal (stderr), and input() reads nothing.
    link_in = os.fdopen(os.dup(0), "r", encoding="utf-8")
    link_out = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    sys.stdin = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
    sys.stdout = sys.stderr

    def send(message):
        link_out.write(json.dumps(message) + "\n")
        link_out.flush()

    def receive():
        line = link_in.readline()
        if not line:
            raise SystemExit(0)
        return json.loads(line)

    safe_int = 2**53 - 1
    filename = "<your program>"

    class StudentError(Exception):
        """An error whose message is already written for you."""

    def encode(value, depth=0):
        """The page's conversion: plain values only, bytes as hex."""
        if depth > 8:
            raise StudentError("Your result is nested too deeply (more than 8 levels).")
        if value is None or isinstance(value, (bool, str)):
            return value
        if isinstance(value, int):
            if abs(value) > safe_int:
                raise StudentError(f"The number {value} is too large to send; send bytes instead, e.g. value.to_bytes(16, 'big').")
            return int(value)
        if isinstance(value, float):
            if value != value or value in (float("inf"), float("-inf")):
                raise StudentError("Numbers sent to the lab must be finite.")
            return float(value)
        if isinstance(value, (bytes, bytearray, memoryview)):
            return {"__bytes__": bytes(value).hex()}
        if isinstance(value, (list, tuple)):
            return [encode(item, depth + 1) for item in value]
        if isinstance(value, dict):
            out = {}
            for key, item in value.items():
                if not isinstance(key, str) or key == "__bytes__":
                    raise StudentError(f"Dictionary keys must be plain strings; got {key!r}.")
                out[str(key)] = encode(item, depth + 1)
            return out
        raise StudentError(f"The lab cannot send a value of type {type(value).__name__}. Use bytes, int, str, list or dict.")

    def describe(error):
        if isinstance(error, StudentError):
            return str(error)[:500]
        line = None
        if isinstance(error, SyntaxError) and error.filename == filename:
            line = error.lineno
        else:
            for frame in reversed(traceback.extract_tb(error.__traceback__)):
                if frame.filename == filename:
                    line = frame.lineno
                    break
        text = f"{type(error).__name__}: {error}"
        return (f"Line {line}: {text}" if line is not None else text)[:500]

    def play_one(source):
        failures = []

        def query(argument):
            try:
                send({"type": "query", "argument": encode(argument)})
                reply = receive()
            except BaseException as error:
                failures.append(error)
                raise
            if reply.get("type") != "reply":
                error = StudentError(str(reply.get("message", "The game ended.")))
                failures.append(error)
                raise error
            return reply["value"]

        class Oracle:
            """Your view of the game: one method, sample, and nothing else."""

            __slots__ = ()

            def __getattr__(self, name):
                if name != "sample":
                    raise AttributeError(f"The oracle has no method {name!r}. This game offers: sample.")
                return lambda *args: query(args[0] if len(args) == 1 else list(args))

            def __setattr__(self, name, value):
                raise AttributeError("The oracle is read-only.")

            def __dir__(self):
                return ["sample"]

            def __repr__(self):
                return "<oracle: sample>"

        try:
            namespace = {"__name__": "__student__"}
            namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
            exec(compile(source, filename, "exec"), namespace)
            program = namespace.get("adversary")
            if not callable(program):
                raise StudentError("Define def adversary(oracle) -> int: at the top level of your program.")
            if inspect.iscoroutinefunction(program):
                raise StudentError("Write def adversary(oracle) -> int: without async; oracle.sample() returns the answer directly.")
            result = program(Oracle())
            if failures:
                raise failures[0]
            if result is None:
                raise StudentError("adversary(oracle) finished without returning anything. End it with return 0 or return 1.")
            if result is True or result is False:  # as on the page
                result = int(result)
            if not isinstance(result, int) or result not in (0, 1):
                raise StudentError("adversary(oracle) must return the number 0 or 1.")
            return {"type": "done", "ok": True, "result": encode(result)}
        except BaseException as error:  # SystemExit and KeyboardInterrupt end the game too
            return {"type": "done", "ok": False, "message": describe(error)}

    send({"type": "ready"})
    while True:
        message = receive()
        if message.get("type") != "run":
            return
        send(play_one(message["source"]))


# ─── this process: it holds every game ──────────────────────────────────────

class GameStopped(Exception):
    """A game ended as an error. The run stops, and the game is not counted as a loss."""


def decode(value):
    if isinstance(value, list):
        return [decode(item) for item in value]
    if isinstance(value, dict):
        if set(value) == {"__bytes__"} and isinstance(value["__bytes__"], str):
            return bytes.fromhex(value["__bytes__"])
        return {key: decode(item) for key, item in value.items()}
    return value


class Runner:
    """One separate Python process for a run, as the page keeps one Python worker."""

    def __init__(self, source, time_limit=TIME_LIMIT):
        if not 1 <= len(source) <= MAX_SOURCE_LENGTH:
            raise GameStopped("Enter a Python attack program of 1–16,000 characters (the page has the same limit).")
        self.source = source
        self.time_limit = time_limit
        self.process = subprocess.Popen(
            [sys.executable, str(HERE / "run_game.py"), "--child"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=str(HERE),
            text=True, encoding="utf-8", bufsize=1,
        )
        self.lines = queue.Queue()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()
        if self._next(START_LIMIT, "Python did not start.").get("type") != "ready":
            raise GameStopped("The separate Python process did not start correctly.")

    def _read(self):
        for line in self.process.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def _next(self, seconds, late):
        try:
            line = self.lines.get(timeout=max(0.0, seconds))
        except queue.Empty:
            self.close()
            raise GameStopped(late) from None
        if line is None:
            self.close()
            raise GameStopped("Your program ended its Python process. Return 0 or 1 instead.")
        try:
            message = json.loads(line)
        except ValueError:
            self.close()
            raise GameStopped("The Python runner sent an invalid oracle request.") from None
        if not isinstance(message, dict):
            self.close()
            raise GameStopped("The Python runner sent an invalid oracle request.")
        return message

    def _send(self, message):
        self.process.stdin.write(json.dumps(message) + "\n")
        self.process.stdin.flush()

    def play(self, game):
        """Run the program once against `game` and return the game's outcome."""
        deadline = time.monotonic() + self.time_limit
        late = f"Your program took longer than {self.time_limit:g} seconds in one game. The Python process was stopped."
        self._send({"type": "run", "source": self.source})
        while True:
            message = self._next(deadline - time.monotonic(), late)
            if message.get("type") == "query":
                try:
                    reply = game.sample(decode(message.get("argument")))
                except Exception as error:  # the game is over at the first broken rule
                    self.close()
                    raise GameStopped(str(error)) from None
                self._send({"type": "reply", "value": reply})
            elif message.get("type") == "done":
                if not message.get("ok"):
                    self.close()
                    raise GameStopped(str(message.get("message", "Your program failed.")))
                try:
                    return game.finish(decode(message.get("result")))
                except Exception as error:
                    self.close()
                    raise GameStopped(str(error)) from None
            else:
                self.close()
                raise GameStopped("The Python runner sent an invalid oracle request.")

    def close(self):
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait()
        self.reader.join(timeout=5)
        for stream in (self.process.stdin, self.process.stdout):
            try:
                stream.close()
            except OSError:
                pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def wilson(successes, trials):
    """The 95% Wilson interval for the true success rate, as on the page."""
    z = 1.959963984540054
    rate = successes / trials
    scale = 1 + z * z / trials
    center = (rate + z * z / (2 * trials)) / scale
    radius = z * math.sqrt(rate * (1 - rate) / trials + z * z / (4 * trials * trials)) / scale
    return max(0.0, center - radius), min(1.0, center + radius)


def main(argv=None):
    from oracle import create_game

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("program", type=Path, help="the Python file with def adversary(oracle) -> int:")
    parser.add_argument("--trials", type=int, default=96, help="how many fresh games to play (default 96)")
    args = parser.parse_args(argv)
    if not 1 <= args.trials <= MAX_TRIALS:
        parser.error(f"--trials must be from 1 to {MAX_TRIALS}")
    source = args.program.read_text(encoding="utf-8")

    wins = completed = 0
    try:
        with Runner(source) as runner:
            for number in range(1, args.trials + 1):
                outcome = runner.play(create_game())
                completed += 1
                wins += int(outcome.won)
                if args.trials <= 20:
                    print(f"game {number}: {'WIN ' if outcome.won else 'loss'}  {outcome.title} ({outcome.detail})")
    except GameStopped as stop:
        print(f"game {completed + 1}: the run stopped: {stop}")
        print(f"Correct the program and run again. {completed} games were completed; as on the page, a broken rule is never counted as a loss.")
        return 1
    low, high = wilson(wins, args.trials)
    rate = wins / args.trials
    print(f"{wins}/{args.trials} correct classes; success {rate:.4f}; signed advantage {2 * rate - 1:.4f}")
    print(f"Wilson 95% success interval {low:.4f} to {high:.4f}; advantage interval {2 * low - 1:.4f} to {2 * high - 1:.4f}")
    print("Each game flips a fair coin for the class and picks one of the 48 stored passages of that class.")
    return 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--child"]:
        child_main()
    else:
        sys.exit(main())
