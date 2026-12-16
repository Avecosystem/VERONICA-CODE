"""A very small ANSI terminal screen.

The Ink UI writes escape sequences, not plain text, so a raw capture of the
output is unreadable: every frame overwrites the last one in the same bytes.
This class keeps a grid of characters and applies the escape sequences, so the
result can be searched like a normal page of text.

It is not a terminal emulator — it implements the handful of sequences that a
TUI actually uses (cursor moves, erases, scrolling and the private modes).
"""

import re

CSI = re.compile(r"\x1b\[([\x20-\x3f]*)([\x40-\x7e])")


class Screen:
    """A character grid that escape sequences are applied to."""

    def __init__(self, width: int = 120, height: int = 40) -> None:
        self.width = width
        self.height = height
        self.grid = [[" "] * width for _ in range(height)]
        self.x = 0
        self.y = 0
        # An escape sequence can be cut in half by the read that delivers it.
        # The rest of it arrives with the next read, so the tail waits here.
        self.pending = ""

    # -- helpers ---------------------------------------------------------

    def _scroll_up(self, count: int = 1) -> None:
        for _ in range(count):
            self.grid.pop(0)
            self.grid.append([" "] * self.width)

    def _blank_row(self) -> list:
        return [" "] * self.width

    # -- writing ---------------------------------------------------------

    def _pending_tail(self, buffer: str, index: int) -> str:
        """The part of an escape sequence that has not arrived yet.

        A read can end in the middle of `ESC [ 2 J`. Writing the half that
        arrived would put the letters `[2` on the screen and lose the clear,
        so the tail is kept until the rest of the sequence shows up.
        """
        rest = buffer[index:]
        if len(rest) < 2:
            return rest
        if rest[1] == "[":
            # A control sequence ends with a byte in the range 0x40..0x7e.
            for offset in range(2, len(rest)):
                if 0x40 <= ord(rest[offset]) <= 0x7e:
                    return ""
            return rest
        if rest[1] == "]":
            # An operating system command ends with BEL or ST.
            for offset in range(2, len(rest)):
                if rest[offset] == "\x07":
                    return ""
                if rest[offset] == "\x1b" and offset + 1 < len(rest) and rest[offset + 1] == "\\":
                    return ""
            return rest
        return ""

    def write(self, data: str) -> None:
        buffer = self.pending + data
        self.pending = ""
        index = 0
        length = len(buffer)
        while index < length:
            char = buffer[index]
            if char == "\x1b":
                match = CSI.match(buffer, index)
                if match:
                    self._csi(match.group(1), match.group(2))
                    index = match.end()
                    continue
                # The sequence is not complete yet: keep it for the next read.
                tail = self._pending_tail(buffer, index)
                if tail:
                    self.pending = tail
                    return
                # OSC and the other escape forms: skip to the terminator.
                cursor = index + 1
                if cursor < length and buffer[cursor] == "]":
                    while cursor < length and buffer[cursor] != "\x07":
                        cursor += 1
                    index = cursor + 1
                    continue
                index += 1
                continue
            if char == "\n":
                self.y += 1
                if self.y >= self.height:
                    self._scroll_up()
                    self.y = self.height - 1
                index += 1
                continue
            if char == "\r":
                self.x = 0
                index += 1
                continue
            if char == "\t":
                self.x = min(self.width - 1, (self.x // 8 + 1) * 8)
                index += 1
                continue
            if char == "\x08":
                self.x = max(0, self.x - 1)
                index += 1
                continue
            if ord(char) < 32:
                index += 1
                continue
            if self.x >= self.width:
                self.x = 0
                self.y += 1
                if self.y >= self.height:
                    self._scroll_up()
                    self.y = self.height - 1
            self.grid[self.y][self.x] = char
            self.x += 1
            index += 1

    def _csi(self, params: str, final: str) -> None:
        clean = params.replace("?", "")
        numbers = [int(part) for part in clean.split(";") if part.isdigit()]
        first = numbers[0] if numbers else 1
        if final in ("H", "f"):
            row = (numbers[0] if len(numbers) > 0 else 1) - 1
            column = (numbers[1] if len(numbers) > 1 else 1) - 1
            self.y = max(0, min(self.height - 1, row))
            self.x = max(0, min(self.width - 1, column))
        elif final == "A":
            self.y = max(0, self.y - first)
        elif final == "B":
            self.y = min(self.height - 1, self.y + first)
        elif final == "C":
            self.x = min(self.width - 1, self.x + first)
        elif final == "D":
            self.x = max(0, self.x - first)
        elif final == "G":
            self.x = max(0, min(self.width - 1, first - 1))
        elif final == "d":
            self.y = max(0, min(self.height - 1, first - 1))
        elif final == "J":
            mode = numbers[0] if numbers else 0
            if mode in (2, 3):
                self.grid = [self._blank_row() for _ in range(self.height)]
            elif mode == 0:
                for column in range(self.x, self.width):
                    self.grid[self.y][column] = " "
                for row in range(self.y + 1, self.height):
                    self.grid[row] = self._blank_row()
            elif mode == 1:
                for row in range(0, self.y):
                    self.grid[row] = self._blank_row()
                for column in range(0, self.x + 1):
                    self.grid[self.y][column] = " "
        elif final == "K":
            mode = numbers[0] if numbers else 0
            if mode == 0:
                for column in range(self.x, self.width):
                    self.grid[self.y][column] = " "
            elif mode == 1:
                for column in range(0, self.x + 1):
                    self.grid[self.y][column] = " "
            else:
                self.grid[self.y] = self._blank_row()
        elif final == "L":
            for _ in range(first):
                self.grid.insert(self.y, self._blank_row())
                self.grid.pop()
        elif final == "M":
            for _ in range(first):
                self.grid.pop(self.y)
                self.grid.append(self._blank_row())
        elif final == "S":
            self._scroll_up(first)
        elif final == "X":
            for column in range(self.x, min(self.width, self.x + first)):
                self.grid[self.y][column] = " "

    # -- reading ---------------------------------------------------------

    def lines(self) -> list:
        """The screen as a list of lines, without the trailing spaces."""
        return ["".join(row).rstrip() for row in self.grid]

    def text(self) -> str:
        """The whole screen as one string."""
        return "\n".join(self.lines())
