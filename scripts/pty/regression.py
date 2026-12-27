#!/usr/bin/env python3
"""The PTY regression of Veronica Code.

The unit tests prove the logic of every command; this proves the wiring in the
real terminal application — the complaints that could only be seen on a screen:

1. the rainbow wordmark comes up when the app starts;
2. the app opens in the folder it was started in — no question about it — and
   the welcome box never comes back once something is typed;
3. the mouse wheel scrolls the conversation (X10, the encoding macOS
   Terminal.app sends, and SGR);
4. a bare "/" opens the command palette instead of printing "unknown command";
5. "/api <url>" switches to another API, shows **its** name and keeps it;
6. ctrl+g focuses the sidebar and the provider picker opens;
7. "/mcp" answers even when no server is configured;
8. "/run" starts the project locally and prints the address, "/stop" ends it.
9. fresh install shows "no API yet" — no OpenRouter anywhere;
10. "/api" with unknown key keeps key, asks for API, fetches models;
11. every registered slash command runs without error in the real terminal.

It needs a real pseudo-terminal, so it runs on macOS and Linux (the CI
windows job skips it). Usage:

    npm run build
    python3 scripts/pty/regression.py
"""

import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from fake_provider import serve  # noqa: E402
from harness import Pty  # noqa: E402

PORT = int(os.environ.get("VERO_FAKE_PORT", "8177"))
SECOND_PORT = PORT + 1
CHECKS = []


def check(name):
    """Register a check."""

    def wrap(function):
        CHECKS.append((name, function))
        return function

    return wrap


def fail(message):
    raise AssertionError(message)


def app_env(home):
    env = dict(os.environ)
    env.update(
        {
            "TERM": "xterm-256color",
            "HOME": home,
            "VERONICA_API_KEY": "sk-fake-test-key",
            "VERONICA_PROVIDER": "custom",
            "VERONICA_BASE_URL": f"http://127.0.0.1:{PORT}/v1",
            "VERONICA_MODEL": "fake/model-a",
            "VERONICA_API_STYLE": "openai",
            "VERONICA_AUTH_STYLE": "bearer",
            "VERONICA_ALLOW_HOST": "127.0.0.1",
        }
    )
    return env


def workspace():
    root = tempfile.mkdtemp(prefix="veronica-pty-")
    with open(os.path.join(root, "index.html"), "w", encoding="utf-8") as handle:
        handle.write("<h1>demo</h1>")
    return root


def start_app(home, work):
    return Pty(
        ["node", os.path.join(ROOT, "dist", "src", "index.js"), "--workspace", work],
        env=app_env(home),
        cwd=work,
        width=160,
        height=40,
    )


def start_launch_app(home, work):
    """The app the way Spotlight starts it: without --workspace.

    The folder question is gone: the app opens in the folder it was started
    from, and the welcome box is the first thing on the screen.
    """
    return Pty(
        ["node", os.path.join(ROOT, "dist", "src", "index.js")],
        env=app_env(home),
        cwd=work,
        width=120,
        height=30,
    )


def config_file(home):
    return os.path.join(home, "Library", "Application Support", "veronica-code", "config.json")


def clear_prompt(session):
    """Empty the prompt box, so the next command starts from nothing."""
    session.send("\x15")  # ctrl+u
    session.pump(0.3)


def wordmark_pattern(word="VERONICA CODE"):
    """The wordmark as it reaches the terminal.

    Every letter of the header wordmark carries its own colour, so the colour
    codes sit *between* the letters: the name never appears as one plain run of
    text in the raw stream. The pattern accepts the codes between the letters,
    which is what makes the multicolour wordmark findable at all.
    """
    return re.compile(r"(?:\x1b\[[0-9;]*m)*".join(re.escape(letter) for letter in word))


def last_wordmark(raw):
    """The last place the wordmark was written, or None."""
    matches = list(wordmark_pattern().finditer(raw))
    return matches[-1] if matches else None


def colour_codes(text):
    """Every colour code of a piece of text.

    The terminal decides how many colours it can show: a full-colour terminal
    writes `38;2;r;g;b`, a 256-colour one writes `38;5;n`. Both are colours,
    so both are counted.
    """
    return set(re.findall(r"\x1b\[(38;2;\d+;\d+;\d+|38;5;\d+)m", text))


@check("the rainbow wordmark comes up when the app starts")
def check_boot(session):
    # The banner is drawn before the interface, so it is read from the raw
    # stream: the screen buffer only holds the last frame.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        if "█" in session.raw and last_wordmark(session.raw):
            return
    fail("the block wordmark was never drawn:\n" + session.raw[-800:])


@check("the welcome box shows the wordmark and the session, pipeline and command cards")
def check_welcome_box(session):
    # The box carries no picture at all: the rainbow VERONICA CODE wordmark
    # stands at the top of it, and the session, pipeline and command cards fill
    # the rest of the band.
    deadline = time.time() + 20
    screen = session.text()
    while time.time() < deadline:
        session.pump(0.4)
        screen = session.text()
        if "╭" in screen and "█   █ █████ ████" in screen:
            break
    screen = session.text()
    if "╭" not in screen:
        fail("the welcome box was not drawn:\n" + screen[-800:])
    if "█   █ █████ ████" not in screen:
        fail("the big wordmark is not inside the box:\n" + screen[-800:])
    for heading in ("SESSION", "PIPELINE", "COMMANDS"):
        if heading not in screen:
            fail(f"the {heading} card is not inside the box:\n" + screen[-800:])
    if "reads request, asks one question" in screen or "reads request, as" in screen:
        fail("the agent flow is still drawn in the welcome box:\n" + screen[-800:])
    for fact in ("API", "MODEL", "MODE"):
        if fact not in screen:
            fail(f"the {fact} fact is not inside the box:\n" + screen[-800:])


@check("the app opens on the welcome box and never asks about the folder")
def check_launch_without_question(session):
    # The app started the way Spotlight starts it: without --workspace. The
    # folder question used to take over the screen; now the folder is simply the
    # one the app was started in and the welcome box is the first thing on the
    # screen.
    home = tempfile.mkdtemp(prefix="veronica-pty-launch-")
    work = workspace()
    other = start_launch_app(home, work)
    try:
        deadline = time.time() + 20
        screen = ""
        while time.time() < deadline:
            other.pump(0.4)
            screen = other.text()
            if "Describe a task" in screen:
                break
        if "Describe a task" not in screen:
            fail("the prompt card never appeared:\n" + screen[-800:])
        if "╭" not in screen:
            fail("the welcome box was not drawn:\n" + screen[-800:])
        if "█   █ █████ ████" not in screen:
            fail("the big wordmark is not inside the box:\n" + screen[-800:])
        for heading in ("SESSION", "PIPELINE", "COMMANDS"):
            if heading not in screen:
                fail(f"the {heading} card is not inside the box:\n" + screen[-800:])
        for fact in ("API", "MODEL", "MODE"):
            if fact not in screen:
                fail(f"the {fact} fact is not inside the box:\n" + screen[-800:])
        # The question is gone for good.
        if "Where should I work" in screen:
            fail("the folder question is still asked:\n" + screen[-800:])
        if "Use this folder" in screen:
            fail("the folder question still offers its options:\n" + screen[-800:])
        # The launch folder is shown by the footer, not by a question.
        if os.path.realpath(work)[:20] not in screen and work[:20] not in screen:
            fail("the launch folder is not shown:\n" + screen[-800:])
    finally:
        other.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("the welcome box never comes back once something is typed")
def check_box_never_returns(session):
    # The user asked for the box to be the first screen and nothing else: once
    # the app asks something or the user types, the screen belongs to the
    # answer.
    home = tempfile.mkdtemp(prefix="veronica-pty-launch-")
    work = workspace()
    other = start_launch_app(home, work)
    try:
        if not other.wait_for("Describe a task", 25):
            fail("the app never started:\n" + other.text()[-800:])
        if "█   █ █████ ████" not in other.text():
            fail("the welcome box was not drawn at the start:\n" + other.text()[-800:])
        other.send_line("/help")
        if not other.wait_for("Type / in the prompt to open the palette", 25):
            fail("the help never appeared:\n" + other.text()[-800:])
        screen = other.text()
        # Only markers unique to the splash can prove it is gone: the block
        # wordmark and the footer hint are drawn by the box alone, and the
        # startup banner wordmark is written only once — a second full wordmark
        # on screen means the box came back. The sidebar that appears next to
        # the transcript has no such rows.
        if "█   █ █████ ████" in screen:
            fail("the wordmark splash box came back after a message:\n" + screen[-800:])
        if "type a task below" in screen:
            fail("the splash hint came back after a message:\n" + screen[-800:])
        if "Describe a task" not in screen:
            fail("the prompt card was lost:\n" + screen[-800:])
    finally:
        other.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("the app starts and shows the prompt")
def check_start(session):
    if not session.wait_for("Describe a task", 25):
        fail("the prompt card never appeared:\n" + session.text())


@check("the caret sits at the start of the prompt")
def check_caret_start(session):
    # The prompt line is: the marker, the caret, then the placeholder. The
    # caret is drawn in reverse video, so it can be found in the raw stream.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.3)
        raw = session.raw
        marker = raw.rfind("Describe a task, or type / for the command palette")
        if marker == -1:
            continue
        head = raw[max(0, marker - 200):marker]
        if "\x1b[7m" in head:
            # The caret is the last thing before the placeholder.
            after = head.rsplit("\x1b[7m", 1)[1]
            if "\x1b[27m" in after:
                # Only colour codes may sit between the caret and the text.
                rest = re.sub(r"\x1b\[[0-9;]*m", "", after.split("\x1b[27m", 1)[1])
                if rest.strip() == "":
                    return
    fail("the caret is not in front of the placeholder:\n" + session.raw[-600:])


@check("the caret blinks")
def check_caret_blink(session):
    before = session.raw.count("\x1b[7m")
    deadline = time.time() + 6
    while time.time() < deadline:
        session.pump(0.4)
        if session.raw.count("\x1b[7m") > before:
            return
    fail("the caret never lit up again:\n" + session.raw[-600:])


@check("the model note shows what the provider publishes")
def check_model_note(session):
    # The provider publishes a name and a context window for fake/model-a; the
    # interface shows both — and nothing it did not publish.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        screen = session.text()
        if "Fake Model A (fast)" in screen:
            if "128k ctx" in screen:
                return
            fail("the context window of the provider is missing:\n" + screen)
    fail("the note of the provider never showed up:\n" + session.text()[-800:])


@check("the credit sits in the box of facts")
def check_credit(session):
    # The credit is the last line of the box of facts on the left; a narrow box
    # cuts the tail off, but the name of the studio always survives.
    if "by Av Ecosystem" not in session.text():
        fail("the credit line is missing:\n" + session.text()[-800:])


@check("the header carries the colours of the banner")
def check_header_rainbow(session):
    # The name in the header is the same mark as the startup banner, so it
    # walks through the rainbow instead of staying one colour.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        match = last_wordmark(session.raw)
        if not match:
            continue
        if len(colour_codes(match.group(0))) >= 3:
            return
    fail("the header wordmark is not multicolour:\n" + session.raw[-800:])


@check("the header names the API in use")
def check_header_api(session):
    # The header is the first line of the screen and the row under the
    # wordmark names the API and the model — the API the user really uses,
    # never a wire format or an old provider id.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        lines = session.text().splitlines()
        for index, line in enumerate(lines):
            if "VERONICA CODE" in line:
                detail = lines[index + 1] if index + 1 < len(lines) else ""
                if f"127.0.0.1:{PORT}" in detail:
                    return
                break
    fail("the header does not name the API:\n" + session.text()[:800])


@check("the prompt card names the API in use")
def check_prompt_card_api(session):
    # The line under the prompt is what the user reads while they type, so it
    # names the API before the model.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        for line in session.text().splitlines():
            if "fake/model-a" in line:
                if f"127.0.0.1:{PORT}" in line:
                    return
                fail("the prompt card does not name the API:\n" + line)
    fail("the prompt card never showed the model:\n" + session.text()[-800:])


@check("the key prompt names the API the key belongs to")
def check_key_prompt_label(session):
    clear_prompt(session)
    session.send_line("/api")
    if not session.wait_for("API key for", 15):
        fail("the key prompt did not name the API:\n" + session.text())
    session.send("\x1b")  # esc closes the prompt again
    session.pump(0.8)
    if "API key for" in session.text():
        fail("the key prompt did not close:\n" + session.text())


@check("the X10 wheel scrolls the conversation")
def check_scroll_x10(session):
    session.send_line("/help")
    if not session.wait_for("Type / in the prompt to open the palette", 20):
        fail("the help never appeared:\n" + session.text())
    session.wheel_up(count=4)
    time.sleep(0.4)
    session.pump(0.4)
    screen = session.text()
    if "scrolled up" not in screen:
        fail("the wheel did not scroll the conversation:\n" + screen)


@check("the wheel reaches the top of the conversation")
def check_scroll_top(session):
    session.wheel_up(count=25)
    time.sleep(0.5)
    session.pump(0.5)
    screen = session.text()
    if "/api" not in screen:
        fail("the top of the conversation was not reached:\n" + screen)
    if "at the top of the conversation" not in screen:
        fail("the top hint is missing:\n" + screen)


@check("the wheel scrolls back to the newest line")
def check_scroll_back(session):
    session.wheel_down(count=40)
    time.sleep(0.5)
    session.pump(0.5)
    if "scrolled up" in session.text():
        fail("the wheel did not follow the conversation again:\n" + session.text())


@check("the SGR wheel scrolls the conversation too")
def check_scroll_sgr(session):
    session.sgr_wheel_up(count=4)
    time.sleep(0.4)
    session.pump(0.4)
    if "scrolled up" not in session.text():
        fail("the SGR wheel did not scroll the conversation:\n" + session.text())
    session.wheel_down(count=40)
    time.sleep(0.4)
    session.pump(0.4)


@check("a bare slash opens the palette and never says unknown command")
def check_slash(session):
    clear_prompt(session)
    session.send("/")
    session.pump(0.8)
    screen = session.text()
    if "commands" not in screen:
        fail("the palette did not open:\n" + screen)
    session.send("\r")
    session.pump(0.8)
    screen = session.text()
    if "unknown command" in screen:
        fail("the bare slash printed an error:\n" + screen)
    if "commands" not in screen:
        fail("the palette closed instead of staying open:\n" + screen)


@check("/api <url> switches the API and shows the new endpoint")
def check_api_switch(session):
    clear_prompt(session)
    session.send_line(f"/api http://127.0.0.1:{SECOND_PORT}/v1")
    if not session.wait_for("Paste the key of this API", 15):
        fail("the key prompt never appeared:\n" + session.text())
    # The prompt names the API the key belongs to — the one just chosen.
    if not session.wait_for(f"API key for 127.0.0.1:{SECOND_PORT}", 10):
        fail("the key prompt does not name the new API:\n" + session.text())
    session.send("sk-fake-second-key")
    session.pump(0.4)
    session.send("\r")
    if not session.wait_for("API changed to", 20):
        fail("the API change was not announced:\n" + session.text())
    screen = session.text()
    if f"127.0.0.1:{SECOND_PORT}" not in screen:
        fail("the new endpoint is not shown:\n" + screen)
    if f"127.0.0.1:{PORT}/v1" in screen:
        fail("the old endpoint is still shown:\n" + screen)


@check("the model list of the new API is fetched")
def check_catalogue(session):
    if not session.wait_for(r"fake/model-[abc]", 20):
        fail("the model list of the new API was not read:\n" + session.text())


@check("the model picker of the new API can be closed")
def check_picker_closed(session):
    # After the switch the picker of the new catalogue opens, so the user sees
    # the models of the API they just chose.
    if not session.wait_for("type to search", 10):
        fail("the model picker did not open:\n" + session.text())
    session.send("\x1b")
    session.pump(0.8)
    if "type to search" in session.text():
        fail("the model picker did not close:\n" + session.text())


@check("the chosen API is written to the config file")
def check_api_persisted(session, home):
    path = config_file(home)
    if not os.path.exists(path):
        fail(f"the config file was not written: {path}")
    with open(path, "r", encoding="utf-8") as handle:
        stored = json.load(handle)
    if stored.get("baseUrl") != f"http://127.0.0.1:{SECOND_PORT}/v1":
        fail(f"the endpoint was not saved: {stored.get('baseUrl')}")
    if stored.get("provider") != "custom":
        fail(f"the provider was not saved: {stored.get('provider')}")


@check("ctrl+g focuses the sidebar")
def check_sidebar(session):
    clear_prompt(session)
    session.send("\x07")  # ctrl+g
    session.pump(0.8)
    if "Sidebar focused" not in session.text():
        fail("the sidebar was not focused:\n" + session.text())
    session.send("\x1b")  # esc leaves the focus again
    session.pump(0.6)


@check("the provider picker opens from the sidebar")
def check_provider_picker(session):
    clear_prompt(session)
    session.send("\x07")  # ctrl+g
    session.pump(0.6)
    # The provider is the first entry while no preview runs, so enter opens
    # the provider picker.
    session.send("\r")
    if not session.wait_for("choose the API", 10):
        fail("the provider picker did not open:\n" + session.text())
    session.send("\x1b")
    session.pump(0.6)
    session.send("\x07")  # ctrl+g leaves the sidebar focus
    session.pump(0.4)


@check("/mcp answers even without a configured server")
def check_mcp(session):
    clear_prompt(session)
    session.send_line("/mcp")
    if not session.wait_for("No MCP server is configured", 15):
        fail("the mcp skill did not answer:\n" + session.text())


@check("a build request asks one question before it plans")
def check_question(session):
    clear_prompt(session)
    session.send_line("make me a website")
    if not session.wait_for("Which stack should the page use", 20):
        fail("the planner did not ask a question:\n" + session.text())
    # The answer is typed into the prompt card and sent with enter.
    session.send("plain HTML")
    session.pump(0.4)
    session.send("\r")
    # The Coder runs quickly after the answer and its blocked turns scroll the
    # Planner's reply off the visible screen, so look in the raw stream too.
    deadline = time.time() + 20
    while time.time() < deadline and "build the demo page" not in session.raw:
        session.pump(0.1)
    if "build the demo page" not in session.raw:
        fail("the planner did not continue after the answer:\n" + session.text())
    # Before the Coder starts, the app tells the user which file it will work
    # on and whether that file already exists (it is checked first).
    if "will work on: index.html — existing file" not in session.raw:
        fail("the app did not announce and check the target file:\n" + session.text())
    # The Coder proposes the file; the run is declined so the pipeline ends
    # and the next check starts with a clean screen.
    if session.wait_for("APPROVAL REQUIRED", 15):
        session.send("n")
        session.pump(0.8)
    session.wait_for("Pipeline finished", 20)


@check("the answer reaches the planner")
def check_answer_reaches_planner(session):
    if "build the demo page" not in session.raw:
        fail("the planner did not plan the answered task:\n" + session.text())


@check("/run starts the project and prints the address")
def check_run(session):
    clear_prompt(session)
    session.send_line("/run")
    if not session.wait_for("APPROVAL REQUIRED", 15):
        fail("the approval dialog never appeared:\n" + session.text())
    session.send("y")
    if not session.wait_for(r"running at http://127\.0\.0\.1:\d+/", 20):
        fail("the preview address was never printed:\n" + session.text())


@check("/stop ends the preview")
def check_stop(session):
    clear_prompt(session)
    session.send_line("/stop")
    if not session.wait_for("stopped", 15):
        fail("the preview was not stopped:\n" + session.text())


@check("a key that names its API switches the app to that API")
def check_key_detection(session):
    # The prefix of a key says which API issued it — `nvapi-` is NVIDIA NIM.
    # The app reads the prefix on this machine and points itself at that API,
    # so the models and the name of the header belong to the API the key came
    # from. The key itself is never sent to another host.
    clear_prompt(session)
    session.send_line("/api")
    if not session.wait_for("API key for", 15):
        fail("the key prompt never appeared:\n" + session.text())
    session.send("nvapi-fake-test-key")
    session.pump(0.4)
    session.send("\r")
    if not session.wait_for("This key belongs to NVIDIA", 20):
        fail("the API of the key was not detected:\n" + session.text())
    screen = session.text()
    if "NVIDIA NIM" not in screen:
        fail("the detected API is not shown:\n" + screen)


# ---- FRESH INSTALL CHECKS ------------------------------------------------

def fresh_app(home, work):
    """Start the app with NO VERONICA_* env vars and NO stored config."""
    env = dict(os.environ)
    for key in list(env.keys()):
        if key.startswith("VERONICA_"):
            del env[key]
    env.update({"TERM": "xterm-256color", "HOME": home})
    return Pty(
        ["node", os.path.join(ROOT, "dist", "src", "index.js"), "--workspace", work],
        env=env,
        cwd=work,
        width=130,
        height=38,
    )


@check("fresh install shows no API yet — no OpenRouter anywhere")
def check_fresh_no_openrouter(session):
    # This check runs in its own fresh environment.
    # The decorator calls it with a session that's already set up with a fake
    # provider, but we need a truly fresh one. So we replace it.
    home = tempfile.mkdtemp(prefix="veronica-fresh-")
    work = workspace()
    fresh = fresh_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        screen = fresh.text()
        if "OpenRouter" in screen:
            fail("OpenRouter is shown on fresh install:\n" + screen)
        if "openai/gpt-4o-mini" in screen:
            fail("openai/gpt-4o-mini is shown on fresh install:\n" + screen)
        if "no API yet" not in screen and "type /api" not in screen:
            fail("fresh install does not say 'no API yet':\n" + screen)
        # /status also says not configured
        clear_prompt(fresh)
        fresh.send_line("/status")
        if not fresh.wait_for("not configured", 10):
            fail("fresh /status does not say 'not configured':\n" + fresh.text())
        # /model is blocked
        clear_prompt(fresh)
        fresh.send_line("/model")
        if not fresh.wait_for("No API is configured", 10):
            fail("fresh /model did not block:\n" + fresh.text())
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("fresh /api with unknown key keeps key and asks for API, then fetches models")
def check_fresh_api_flow(session):
    home = tempfile.mkdtemp(prefix="veronica-fresh-")
    work = workspace()
    fresh = fresh_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        # Open /api masked prompt
        clear_prompt(fresh)
        fresh.send_line("/api")
        if not fresh.wait_for("API key:", 15):
            fail("the key prompt did not open:\n" + fresh.text())
        # Paste an unknown key (no prefix the app recognizes)
        fresh.send("sk-unknown-fake-key")
        fresh.pump(0.4)
        fresh.send("\r")
        if not fresh.wait_for("API key stored", 10):
            fail("unknown key was not accepted:\n" + fresh.text())
        # Now the provider picker should open
        if not fresh.wait_for("choose the API", 15):
            fail("provider picker did not open after unknown key:\n" + fresh.text())
        # Choose our fake provider
        fresh.send(f"http://127.0.0.1:{PORT}/v1")
        fresh.pump(0.4)
        fresh.send("\r")
        if not fresh.wait_for("API set to", 20):
            fail("endpoint was not accepted:\n" + fresh.text())
        if not fresh.wait_for("model set to", 20):
            fail("models were not auto-fetched:\n" + fresh.text())
        # The header should now show the real API
        screen = fresh.text()
        if "127.0.0.1" not in screen:
            fail("header does not show the chosen API:\n" + screen)
        if "fake/model" not in screen:
            fail("header does not show the chosen model:\n" + screen)
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


# ---- SLASH COMMAND AUDIT -------------------------------------------------

ALL_SLASH_COMMANDS = [
    "/help",
    "/status",
    "/doctor",
    "/model",
    "/models",
    "/api",
    "/provider",
    "/allowhost",
    "/plan",
    "/review",
    "/web",
    "/site",
    "/app",
    "/uiux",
    "/integrate",
    "/fix",
    "/init",
    "/workspace",
    "/run",
    "/stop",
    "/mcp",
    "/logs",
    "/clear",
    "/history",
    "/session",
    "/palette",
    "/search",
    "/config",
    "/skill",
    "/skills",
    "/install",
    "/uninstall",
    "/update",
    "/translate",
    "/theme",
    "/mode",
    "/exit",
    "/quit",
]


def slash_app(home, work):
    """Start with a working fake provider so commands have an API."""
    env = dict(os.environ)
    for key in list(env.keys()):
        if key.startswith("VERONICA_"):
            del env[key]
    env.update(
        {
            "TERM": "xterm-256color",
            "HOME": home,
            "VERONICA_API_KEY": "sk-fake-test-key",
            "VERONICA_PROVIDER": "custom",
            "VERONICA_BASE_URL": f"http://127.0.0.1:{PORT}/v1",
            "VERONICA_MODEL": "fake/model-a",
            "VERONICA_API_STYLE": "openai",
            "VERONICA_AUTH_STYLE": "bearer",
            "VERONICA_ALLOW_HOST": "127.0.0.1",
        }
    )
    return Pty(
        ["node", os.path.join(ROOT, "dist", "src", "index.js"), "--workspace", work],
        env=env,
        cwd=work,
        width=130,
        height=38,
    )


@check("every registered slash command runs without error in the real terminal")
def check_all_slash_commands(session):
    home = tempfile.mkdtemp(prefix="veronica-slash-")
    work = workspace()
    fresh = slash_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        for cmd in ALL_SLASH_COMMANDS:
            clear_prompt(fresh)
            fresh.send_line(cmd)
            fresh.pump(2.0)
            screen = fresh.text()
            # The command should not crash with an unhandled error
            if "ERROR:" in screen and "unknown command" not in screen:
                fail(f"{cmd} produced an ERROR:\n{screen[-600:]}")
            # Commands that open a modal (like /model, /api) should be cancelled
            if cmd in ("/model", "/models", "/api", "/provider", "/palette", "/search", "/skill", "/skills", "/install", "/theme"):
                fresh.send("\x1b")  # esc closes modals
                fresh.pump(0.5)
            elif cmd in ("/run",):
                # /run needs approval
                if fresh.wait_for("APPROVAL REQUIRED", 3):
                    fresh.send("n")
                    fresh.pump(0.5)
            elif cmd in ("/workspace",):
                # /workspace without arg just prints current
                pass
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("basic question gets a normal Planner answer — no pipeline started")
def check_planner_answers_question(session):
    home = tempfile.mkdtemp(prefix="veronica-qa-")
    work = workspace()
    fresh = slash_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        clear_prompt(fresh)
        fresh.send_line("what is a closure in javascript")
        # The fake provider answers with "This is a greeting, not a task" and
        # "Hello from the fake provider" — both indicate the Planner answered
        # and the pipeline was skipped. We wait for either marker.
        if not fresh.wait_for("not a task", 30) and not fresh.wait_for("fake provider", 30):
            fail("the planner did not answer the question:\n" + fresh.text())
        screen = fresh.text()
        # The pipeline should NOT start - no approval, no coder, no executor
        if "APPROVAL REQUIRED" in screen:
            fail("a basic question started the approval gate:\n" + screen)
        # The sidebar shows pipeline stages as indicators (○ coder), but the
        # transcript must show they were SKIPPED, not started.
        if "coder started" in screen.lower():
            fail("a basic question started the coder:\n" + screen)
        if "executor started" in screen.lower():
            fail("a basic question started the executor:\n" + screen)
        if "reviewer started" in screen.lower():
            fail("a basic question started the reviewer:\n" + screen)
        # Must show the skip messages
        if "skipped — not needed" not in screen:
            fail("the pipeline stages were not skipped:\n" + screen)
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("session tabs open, switch and keep each tab's draft and transcript")
def check_session_tabs(session):
    home = tempfile.mkdtemp(prefix="veronica-tabs-")
    work = workspace()
    fresh = slash_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        screen = fresh.text()
        if "1 Session 1" not in screen or "ctrl+t new" not in screen:
            fail("the session tab strip is missing:\n" + screen[:800])
        # Type a draft into tab 1, open tab 2 with ctrl+t: the draft belongs to
        # tab 1 and must not follow the user into the new tab.
        fresh.send("draft one")
        fresh.pump(0.6)
        if "draft one" not in fresh.text():
            fail("the draft was not typed into tab 1:\n" + fresh.text()[-500:])
        fresh.send("\x14")
        fresh.pump(1.0)
        screen = fresh.text()
        if "2 Session 2" not in screen:
            fail("ctrl+t did not open a second tab:\n" + screen[:800])
        if "draft one" in screen:
            fail("the draft of tab 1 leaked into tab 2:\n" + screen[-800:])
        # /session 1 goes back to tab 1 and brings its draft back.
        fresh.send_line("/session 1")
        fresh.pump(1.2)
        screen = fresh.text()
        if "switched to Session 1" not in screen and "draft one" not in screen:
            fail("/session 1 did not restore tab 1:\n" + screen[-800:])
        if "draft one" not in screen:
            fail("the draft of tab 1 was not restored:\n" + screen[-800:])
        # ctrl+n moves to the next tab (tab 2), which is still empty.
        fresh.send("\x0e")
        fresh.pump(1.0)
        screen = fresh.text()
        if "switched to Session 2" not in screen:
            fail("ctrl+n did not switch to the next tab:\n" + screen[-800:])
        if "draft one" in screen:
            fail("tab 2 shows the draft of tab 1:\n" + screen[-800:])
        # /session list shows both tabs with the active mark.
        fresh.send_line("/session")
        fresh.pump(1.0)
        screen = fresh.text()
        if "Session 1" not in screen or "active" not in screen:
            fail("/session did not list the tabs:\n" + screen[-800:])
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


@check("a cut-off Coder reply is retried and the file is really created")
def check_broken_coder_reply_retry(session):
    home = tempfile.mkdtemp(prefix="veronica-broken-json-")
    work = workspace()
    fresh = slash_app(home, work)
    try:
        if not fresh.wait_for("Describe a task", 25):
            fail("the app never started:\n" + fresh.text())
        clear_prompt(fresh)
        fresh.send_line("make a brokentest page in brokentest.html")
        if not fresh.wait_for("Which stack", 20):
            fail("the planner did not ask its question:\n" + fresh.text())
        fresh.send("plain HTML")
        fresh.pump(0.4)
        fresh.send("\r")
        if not fresh.wait_for("cut off", 30) and not fresh.wait_for("not valid JSON", 30):
            fail("the cut-off reply was not noticed:\n" + fresh.text())
        # The app asks for a valid reply, the Coder reads the plan and the
        # complete write reaches the approval gate.
        if not fresh.wait_for("APPROVAL REQUIRED", 30):
            fail("the Coder write never reached the approval gate:\n" + fresh.text()[-1200:])
        fresh.send("y")
        # The Executor's file check chain needs its own approval. Wait for the
        # file dialog to close first so the old dialog is not mistaken for it.
        deadline = time.time() + 15
        while time.time() < deadline and "APPROVAL REQUIRED" in fresh.text():
            fresh.pump(0.2)
        deadline = time.time() + 25
        while time.time() < deadline:
            if "APPROVAL REQUIRED" in fresh.text() and "command: test -f brokentest.html" in fresh.text():
                break
            fresh.pump(0.2)
        if "command: test -f brokentest.html" not in fresh.text():
            fail("the Executor verification never asked for approval:\n" + fresh.text()[-1200:])
        fresh.send("y")
        if not fresh.wait_for("Pipeline finished", 25):
            fail("the pipeline did not finish:\n" + fresh.text()[-1200:])
        target = os.path.join(work, "brokentest.html")
        if not os.path.exists(target):
            fail("the file was not created:\n" + fresh.text()[-1200:])
        content = open(target, "r", encoding="utf-8").read()
        if "hello from the fake provider" not in content:
            fail("the file content is wrong: " + repr(content))
        if "Verification commands run: 1" not in fresh.raw:
            fail("the verification chain did not run:\n" + fresh.raw[-1200:])
    finally:
        fresh.close()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)


def main():
    if not os.path.exists(os.path.join(ROOT, "dist", "src", "index.js")):
        print("FAIL: the app is not built — run `npm run build` first")
        return 2

    server = serve(PORT)
    second = serve(SECOND_PORT)
    for instance in (server, second):
        threading.Thread(target=instance.serve_forever, daemon=True).start()
    time.sleep(0.4)

    home = tempfile.mkdtemp(prefix="veronica-pty-home-")
    work = workspace()
    session = start_app(home, work)
    passed = 0
    failed = 0
    try:
        for name, function in CHECKS:
            try:
                if function.__code__.co_argcount == 2:
                    function(session, home)
                else:
                    function(session)
                print(f"PASS: {name}")
                passed += 1
            except AssertionError as error:
                print(f"FAIL: {name}\n      {error}")
                failed += 1
    finally:
        session.close()
        server.shutdown()
        second.shutdown()
        shutil.rmtree(home, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)

    print(f"\n{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
