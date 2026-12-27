"""A fake OpenAI-compatible provider for the PTY regression.

The regression has to drive the real TUI, and the real TUI talks to a real
endpoint. This server answers like an OpenAI-compatible API:

- `GET /v1/models` returns a small catalogue;
- `POST /v1/chat/completions` returns one JSON object per agent, so the
  Planner, the Coder, the Reviewer and the Executor can each be followed
  through the pipeline.

The answers are decided by the system prompt: it names the agent, so the
server knows which role is talking.
"""

import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODELS = [
    # The first model publishes a name and a context window, the second only a
    # name, the third nothing at all — the three cases the interface shows.
    {"id": "fake/model-a", "object": "model", "name": "Fake Model A (fast)", "context_length": 131072},
    {"id": "fake/model-b", "object": "model", "name": "Fake Model B"},
    {"id": "fake/model-c", "object": "model"},
]

GREETING = re.compile(r"\b(hello|hi|hey|thanks|thank you|who are|what is|explain)\b", re.IGNORECASE)


def _planner_reply(user: str) -> dict:
    if GREETING.search(user):
        return {
            "thought": "This is a greeting, not a task.",
            "intent": "answer",
            "answer": "Hello from the fake provider.",
        }
    if "options" in user.lower() or "choices" in user.lower():
        return {
            "thought": "There are several sensible ways to do this.",
            "intent": "build",
            "options": [
                {"label": "Path A", "detail": "the first way"},
                {"label": "Path B", "detail": "the second way"},
            ],
        }
    # A build request: the planner asks one question first and only plans
    # after the user has answered it.
    if "The user answered" in user:
        if "brokentest" in user:
            return {
                "thought": "Now the plan can be made.",
                "intent": "build",
                "plan": {
                    "goal": "build the broken-json page",
                    "steps": [{"file": "brokentest.html", "action": "create", "detail": "write the page"}],
                    "verify": "test -f brokentest.html && echo ready",
                },
            }
        return {
            "thought": "Now the plan can be made.",
            "intent": "build",
            "plan": {
                "goal": "build the demo page",
                "steps": [{"file": "index.html", "action": "create", "detail": "write the page"}],
                "verify": "npm test",
            },
        }
    return {
        "thought": "The user wants something made, so one question first.",
        "intent": "confirm",
        "answer": "Which stack should the page use — plain HTML or React?",
    }


def build_reply(messages: list) -> dict:
    """The answer for one request, decided by the agent in the system prompt."""
    system = "\n".join(str(m.get("content", "")) for m in messages if m.get("role") == "system")
    user = "\n".join(str(m.get("content", "")) for m in messages if m.get("role") == "user")

    agent = "planner"
    for name in ("PLANNER", "CODER", "REVIEWER", "EXECUTOR"):
        if f"You are the {name} agent" in system:
            agent = name.lower()
            break

    if agent == "planner":
        return _planner_reply(user)
    if agent == "coder":
        if "brokentest" in user:
            # The regression for a real model slip: the first reply is cut off
            # mid-write, then the app asks for a valid reply, the Coder reads
            # the plan and writes the complete file.
            if "OK: created" in user or "OK: updated" in user:
                return {"thought": "Done.", "summary": "Wrote brokentest.html.", "actions": []}
            if "FILE .veronica/plans/" in user:
                return {
                    "thought": "Writing the page.",
                    "actions": [
                        {
                            "type": "write_file",
                            "path": "brokentest.html",
                            "content": "<h1>hello from the fake provider</h1>",
                        }
                    ],
                }
            if "cut off" in user or "not valid JSON" in user:
                match = re.search(r"Plan file: (\S+)", user)
                if match:
                    return {"thought": "Reading the plan.", "actions": [{"type": "read_file", "path": match.group(1)}]}
            return '{"thought":"writing","actions":[{"type":"write_file","path":"brokentest.html","content":"<h1>cut'
        return {
            "thought": "Writing the page.",
            "actions": [
                {
                    "type": "write_file",
                    "path": "index.html",
                    "content": "<h1>hello from the fake provider</h1>",
                }
            ],
        }
    if agent == "reviewer":
        return {"thought": "The change looks right.", "summary": "The change looks correct."}
    if agent == "executor" and "brokentest" in user:
        if "COMMAND test -f brokentest.html" in user:
            return {"thought": "The check passed.", "summary": "The check passed.", "actions": []}
        match = re.search(r"Plan file: (\S+)", user)
        actions = []
        if match:
            actions.append({"type": "read_file", "path": match.group(1)})
        actions.append({"type": "run_command", "command": "test -f brokentest.html && echo ready"})
        return {"thought": "Checking the page.", "actions": actions}
    return {"thought": "The check passed.", "summary": "The check passed."}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 — the name is fixed by BaseHTTPRequestHandler
        if self.path.rstrip("/").endswith("/models"):
            self._json({"object": "list", "data": MODELS})
            return
        self._json({"error": {"message": "not found"}}, 404)

    def do_POST(self) -> None:  # noqa: N802 — the name is fixed by BaseHTTPRequestHandler
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            payload = {}
        messages = payload.get("messages") or []
        reply = build_reply(messages)
        # A string reply is returned as-is so a test can send broken JSON.
        content = reply if isinstance(reply, str) else json.dumps(reply)
        self._json(
            {
                "id": "fake-completion",
                "object": "chat.completion",
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": content},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
            }
        )

    def log_message(self, *args) -> None:
        """Keep the console quiet."""


def serve(port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    return server


if __name__ == "__main__":
    import sys

    chosen = int(sys.argv[1]) if len(sys.argv) > 1 else 8177
    instance = serve(chosen)
    print(f"fake provider on http://127.0.0.1:{chosen}/v1", flush=True)
    instance.serve_forever()
