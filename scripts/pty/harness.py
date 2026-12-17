"""Drive the built TUI in a real pseudo-terminal.

The unit tests cover the logic; this covers the wiring. A terminal application
only behaves like a terminal application when it has a terminal, so the app is
started on a pty, its output is read into a screen buffer, and the keys — the
mouse reports included — are written to the master side of the same pty.
"""

import codecs
import fcntl
import os
import pty
import re
import select
import struct
import subprocess
import termios
import time
from typing import Dict, List, Optional

from term_screen import Screen

# X10 mouse report of macOS Terminal.app: ESC [ M <button> <column> <row>.
# The button number is the byte value minus 32, so the wheel is 64 and 65.
# A real terminal always sends all three bytes behind the "M".
X10_WHEEL_UP = b"\x1b[M\x60\x48\x34"  # button 64 (wheel up), column 40, row 20
X10_WHEEL_DOWN = b"\x1b[M\x61\x48\x34"  # button 65 (wheel down)
# SGR mouse report: ESC [ < 64 ; column ; row M.
SGR_WHEEL_UP = "\x1b[<64;20;10M"
SGR_WHEEL_DOWN = "\x1b[<65;20;10M"


class Pty:
    """One terminal session with the app inside it."""

    def __init__(
        self,
        argv: List[str],
        env: Optional[Dict[str, str]] = None,
        cwd: Optional[str] = None,
        width: int = 120,
        height: int = 40,
    ) -> None:
        self.master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", height, width, 0, 0))
        # Ink asks `is-in-ci` and, when the answer is yes, keeps the interactive
        # frame back and prints next to nothing — an empty screen for a test
        # that only ever sees a terminal. This pty is a terminal and the app is
        # driven like one, so the CI marker must not leak into the child.
        env = dict(env or {})
        env.pop("CI", None)
        self.process = subprocess.Popen(
            argv,
            stdin=slave,
            stdout=slave,
            stderr=slave,
            env=env,
            cwd=cwd,
            close_fds=True,
        )
        os.close(slave)
        self.screen = Screen(width, height)
        self.decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self.raw = ""

    # -- reading ---------------------------------------------------------

    def pump(self, duration: float = 0.2) -> str:
        """Read what the app has written for a moment."""
        deadline = time.time() + duration
        while True:
            timeout = deadline - time.time()
            if timeout <= 0:
                break
            ready, _, _ = select.select([self.master], [], [], timeout)
            if not ready:
                continue
            try:
                data = os.read(self.master, 65536)
            except OSError:
                break
            if not data:
                break
            text = self.decoder.decode(data)
            self.raw += text
            self.screen.write(text)
        return self.screen.text()

    def text(self) -> str:
        """The screen as it stands right now."""
        return self.screen.text()

    def wait_for(self, pattern: str, timeout: float = 20.0) -> bool:
        """Wait until the pattern shows up on the screen."""
        expression = re.compile(pattern)
        deadline = time.time() + timeout
        while time.time() < deadline:
            if expression.search(self.screen.text()):
                return True
            self.pump(0.15)
        return bool(expression.search(self.screen.text()))

    def wait_for_text(self, pattern: str, timeout: float = 20.0) -> str:
        """Wait for the pattern and return what was on the screen."""
        self.wait_for(pattern, timeout)
        return self.screen.text()

    # -- writing ---------------------------------------------------------

    def send(self, data) -> None:
        if isinstance(data, str):
            data = data.encode("utf-8")
        os.write(self.master, data)

    def send_line(self, text: str, settle: float = 0.35) -> None:
        """Type a line and press enter, in two writes."""
        self.send(text)
        time.sleep(0.08)
        self.send("\r")
        self.pump(settle)

    def send_key(self, key: str, settle: float = 0.25) -> None:
        """Press one key and give the app a moment to react."""
        self.send(key)
        self.pump(settle)

    def wheel_up(self, count: int = 1, settle: float = 0.25) -> None:
        for _ in range(count):
            self.send(X10_WHEEL_UP)
            time.sleep(0.05)
        self.pump(settle)

    def wheel_down(self, count: int = 1, settle: float = 0.25) -> None:
        for _ in range(count):
            self.send(X10_WHEEL_DOWN)
            time.sleep(0.05)
        self.pump(settle)

    def sgr_wheel_up(self, count: int = 1, settle: float = 0.25) -> None:
        for _ in range(count):
            self.send(SGR_WHEEL_UP)
            time.sleep(0.05)
        self.pump(settle)

    # -- ending ----------------------------------------------------------

    def close(self) -> None:
        try:
            self.process.terminate()
            self.process.wait(timeout=5)
        except Exception:
            try:
                self.process.kill()
            except Exception:
                pass
        try:
            os.close(self.master)
        except OSError:
            pass
