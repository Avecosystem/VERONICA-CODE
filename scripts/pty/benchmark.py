#!/usr/bin/env python3
"""How long the terminal stays empty before the welcome screen is there.

The regression proves the screen is *right*; this proves it *arrives*. It
starts the built app on a pty — the same harness the regression uses — reads
the stream as it comes and reports two numbers per run:

    boot     the first thing the app draws (the startup banner)
    welcome  the wordmark, the three cards and the footer hint are all up

These are the milliseconds a user actually waits for. The budgets live in one
place — `scripts/bench.mjs`, which measures the whole picture and calls this
script. Usage:

    npm run build
    python3 scripts/pty/benchmark.py            # the numbers
    python3 scripts/pty/benchmark.py --json     # one JSON object for the gate
"""

import json
import os
import re
import statistics
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from harness import Pty  # noqa: E402

ENTRY = os.path.join(ROOT, "dist", "src", "index.js")

# The footer hint of the welcome box: the one line that is on no other screen.
WELCOME = re.compile(r"type a task below")

# The welcome screen may take a moment; the run is a failure after that, not a
# number. A cold machine with a busy disk is slow, not broken.
TIMEOUT_MS = 20000.0
RUNS = 5
DEFAULT_WIDTH = 160
DEFAULT_HEIGHT = 40


def fresh_env() -> dict:
    """A first-run environment: no stored config, no CI marker, no key."""
    env = dict(os.environ)
    env.pop("CI", None)
    for key in [key for key in env if key.startswith("VERONICA_")]:
        env.pop(key, None)
    env["TERM"] = "xterm-256color"
    env["HOME"] = tempfile.mkdtemp(prefix="veronica-bench-home-")
    return env


def measure(width: int = DEFAULT_WIDTH, height: int = DEFAULT_HEIGHT) -> dict:
    """Time one cold start: the banner and then the welcome screen."""
    env = fresh_env()
    home = env["HOME"]
    started = time.time()
    session = Pty(["node", ENTRY], env=env, cwd=home, width=width, height=height)
    boot = None
    welcome = None
    try:
        deadline = started + TIMEOUT_MS / 1000.0
        while time.time() < deadline:
            session.pump(0.02)
            screen = session.text()
            now = time.time()
            if boot is None and screen.strip():
                boot = (now - started) * 1000.0
            if WELCOME.search(screen):
                welcome = (now - started) * 1000.0
                break
    finally:
        session.close()
    return {"boot_ms": boot, "welcome_ms": welcome}


def median(values):
    clean = [value for value in values if value is not None]
    return round(statistics.median(clean), 1) if clean else None


def main(argv: list) -> int:
    as_json = "--json" in argv
    runs = RUNS
    for index, token in enumerate(argv):
        if token == "--runs" and index + 1 < len(argv):
            runs = max(1, int(argv[index + 1]))

    samples = [measure() for _ in range(runs)]
    report = {
        "runs": runs,
        "boot_ms": median([sample["boot_ms"] for sample in samples]),
        "welcome_ms": median([sample["welcome_ms"] for sample in samples]),
        "samples": samples,
    }

    if as_json:
        print(json.dumps(report))
    else:
        print(f"first frame (median of {runs} cold starts)")
        print(f"  boot banner  {report['boot_ms']} ms")
        print(f"  welcome box  {report['welcome_ms']} ms")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
