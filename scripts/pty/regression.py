#!/usr/bin/env python3
"""The PTY regression of Veronica Code.

The unit tests prove the logic of every command; this proves the wiring in the
real terminal application — the complaints that could only be seen on a screen:

1. the rainbow wordmark comes up when the app starts;
2. the mouse wheel scrolls the conversation (X10, the encoding macOS
   Terminal.app sends, and SGR);
3. a bare "/" opens the command palette instead of printing "unknown command";
4. "/api <url>" switches to another API, shows **its** name and keeps it;
5. ctrl+g focuses the sidebar and the provider picker opens;
6. "/mcp" answers even when no server is configured;
7. "/run" starts the project locally and prints the address, "/stop" ends it.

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
        width=120,
        height=40,
    )


def config_file(home):
    return os.path.join(home, "Library", "Application Support", "veronica-code", "config.json")


def clear_prompt(session):
    """Empty the prompt box, so the next command starts from nothing."""
    session.send("\x15")  # ctrl+u
    session.pump(0.3)


@check("the rainbow wordmark comes up when the app starts")
def check_boot(session):
    # The banner is drawn before the interface, so it is read from the raw
    # stream: the screen buffer only holds the last frame.
    deadline = time.time() + 20
    while time.time() < deadline:
        session.pump(0.4)
        if "█" in session.raw and "VERONICA CODE" in session.raw:
            return
    fail("the block wordmark was never drawn:\n" + session.raw[-800:])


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


@check("the credit sits under the wordmark")
def check_credit(session):
    if "by Av Ecosystem .. BABE AI" not in session.text():
        fail("the credit line is missing:\n" + session.text()[-800:])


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
    if not session.wait_for("Paste your API key", 15):
        fail("the key prompt never appeared:\n" + session.text())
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
    if not session.wait_for("build the demo page", 20):
        fail("the planner did not continue after the answer:\n" + session.text())
    # The Coder proposes the file; the run is declined so the pipeline ends
    # and the next check starts with a clean screen.
    if session.wait_for("APPROVAL REQUIRED", 15):
        session.send("n")
        session.pump(0.8)
    session.wait_for("Pipeline finished", 20)


@check("the answer reaches the planner")
def check_answer_reaches_planner(session):
    if "build the demo page" not in session.text():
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
