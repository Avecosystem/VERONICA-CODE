#!/usr/bin/env python3
"""Release gate for Veronica Code.

Run after `npm run build` (the `npm run verify` script does both):

    npm run verify
    python3 scripts/verify.py

It checks things the TypeScript compiler cannot: that this README documents
exactly the install platforms and slash commands the app actually ships, that
the translated READMEs are present and code-safe, that the splash shows the
rainbow wordmark and the session, pipeline and command cards with no picture of
any kind, that the plan file stays inside `.veronica/plans/` and never bypasses
the approval gate for code writes, and that the built plan-file, safety and
splash test suites pass.

Standard library only; works on Python 3.8+ on macOS, Linux and Windows.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRANSLATIONS = {
    "README.zh-CN.md": "简体中文",
    "README.pt-BR.md": "Português",
    "README.bn.md": "বাংলা",
}
INSTALL_HEADINGS = (
    "### macOS — Apple Silicon",
    "### macOS — Intel",
    "### Windows",
    "### Linux",
)
REPO_URL = "https://github.com/Avecosystem/VERONICA-CODE.git"
REMOVED_PICTURES = (
    "assets/veronica-mascot.png",
    "src/ui/mascot.ts",
    "src/ui/components/Mascot.tsx",
    "scripts/render-mascot.mjs",
    "src/ui/cloud.ts",
    "src/ui/components/CloudMark.tsx",
)

failures = []
passed = 0


def check(name, condition, detail=""):
    """Record one check."""
    global passed
    if condition:
        passed += 1
        print("  ok   " + name)
    else:
        line = "  FAIL " + name + (": " + detail if detail else "")
        print(line)
        failures.append(line.strip())


def read(relative):
    """Read a repository text file."""
    return (ROOT / relative).read_text(encoding="utf-8")


def section(markdown, heading):
    """Return the text between one heading and the next heading of the same level."""
    start = markdown.find(heading)
    if start == -1:
        return ""
    body_start = markdown.find("\n", start)
    if body_start == -1:
        return ""
    rest = markdown[body_start + 1 :]
    match = re.search(r"\n#{1,6} ", rest)
    return rest[: match.start()] if match else rest


def node_commands():
    """Ask the built app for every slash command it ships."""
    script = (
        "const {SKILLS} = await import('./dist/src/ui/skills.js');"
        "const {PRESET_SKILLS} = await import('./dist/src/ui/skillPacks.js');"
        "console.log(JSON.stringify([...SKILLS, ...PRESET_SKILLS].map((s) => s.name)));"
    )
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "node could not list the skills")
    return json.loads(result.stdout.strip())


def document_has_command(text, name):
    """True when a slash command appears as its own code span (not a prefix of another)."""
    pattern = r"`/" + re.escape(name) + r"(?=[`\s|<])"
    return re.search(pattern, text) is not None


def run_node_tests(files):
    """Run selected compiled test suites with node:test."""
    cmd = ["node", "--test"] + ["dist/tests/" + name for name in files]
    result = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True)
    output = (result.stdout or "") + (result.stderr or "")
    summary = ""
    for line in output.splitlines():
        if line.startswith("# pass") or line.startswith("# fail"):
            summary += line + " "
    return result.returncode == 0, summary.strip() or output.strip()[-400:]


def main():
    print("Veronica Code verify\n")

    # Built artifacts first: the rest of the gate inspects what ships.
    print("build")
    check("dist/src/index.js exists", (ROOT / "dist/src/index.js").is_file())
    check("dist/src/agents/planFile.js exists", (ROOT / "dist/src/agents/planFile.js").is_file())
    check("dist/tests/planFile.test.js exists", (ROOT / "dist/tests/planFile.test.js").is_file())

    # README: install commands, prompt example and slash command coverage.
    print("\nREADME")
    readme = read("README.md")
    for heading in INSTALL_HEADINGS:
        body = section(readme, heading)
        check(
            "install section: " + heading.replace("### ", ""),
            heading in readme and REPO_URL in body and ("./install.sh" in body or "npm run setup" in body),
            "missing heading, repo URL or install command",
        )
    prompt_line = next((line for line in readme.splitlines() if line.startswith("Build ·")), None)
    check("prompt bar example is present", prompt_line is not None)
    check("prompt bar example does not use Desktop", prompt_line is not None and "Desktop" not in prompt_line)
    check("README says the npm package is not published yet", "not published" in readme)
    check("README documents the plan file directory", ".veronica/plans/" in readme)

    try:
        commands = node_commands()
        missing = [name for name in commands if not document_has_command(readme, name)]
        check(
            "README lists all %d slash commands" % len(commands),
            len(missing) == 0,
            "missing: " + ", ".join("/" + name for name in missing),
        )
    except Exception as error:  # noqa: BLE001 - report any problem as a failed check
        commands = []
        check("slash commands can be read from the build", False, str(error))

    # Translations: preserved, code-safe and complete.
    print("\ntranslations")
    for filename, label in TRANSLATIONS.items():
        path = ROOT / filename
        check(filename + " exists", path.is_file())
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        check(filename + " has its language label", label in text)
        check(filename + " keeps the repo URL", REPO_URL in text)
        check(filename + " keeps the install command", "./install.sh" in text or "npm run setup" in text)
        check(filename + " has an even number of code fences", text.count("```") % 2 == 0)
        missing = [name for name in commands if not document_has_command(text, name)]
        check(
            filename + " lists all %d slash commands" % len(commands),
            len(missing) == 0,
            "missing: " + ", ".join("/" + name for name in missing),
        )

    # Splash: the VERONICA title and two cards, with no agent flow and no picture.
    print("\nsplash")
    splash = read("src/ui/components/Splash.tsx")
    check(
        "Splash draws the VERONICA title without the agent flow",
        "VERONICA" in splash
        and "reads request, asks one question" not in splash
        and "reads plan, implements every step" not in splash,
    )
    check(
        "Splash draws the session and commands cards",
        all(word in splash for word in ("SESSION", "COMMANDS")),
    )
    check(
        "Splash carries no character picture",
        re.search(r"Mascot|mascot|CloudMark|cloud", splash) is None,
    )
    for gone in REMOVED_PICTURES:
        check("removed: " + gone, not (ROOT / gone).exists())

    # Plan file: inside the workspace, written without the approval gate, wired to prompts.
    print("\nplan file")
    plan_file = read("src/agents/planFile.ts")
    check("plan files live under .veronica/plans", ".veronica/plans" in plan_file)
    check("plan files go through the workspace guard", "resolveWorkspacePath" in plan_file)
    check("plan files are written atomically", "writeTextFileAtomic" in plan_file)
    check(
        "plan file creation never opens the approval gate",
        "gate.request" not in plan_file and "approvalGate" not in plan_file,
    )
    prompts = read("src/agents/prompts.ts")
    check("prompts name the plan file", "Plan file:" in prompts)
    check("coder is told to read the plan file first", "Read the plan file first" in prompts)
    check("agents are told to read the plan freely", "flexibly" in prompts)
    orchestrator = read("src/agents/orchestrator.ts")
    check("orchestrator creates the plan file", "createPlanFile(" in orchestrator)
    check("orchestrator updates plan progress", "rewritePlanFile(" in orchestrator)
    check("orchestrator blocks a coder write before the plan is read", "BLOCKED: read the plan file" in orchestrator)
    check("orchestrator announces plan files", "type: 'plan-file'" in orchestrator)
    check("event union has plan-file", "'plan-file'" in read("src/agents/types.ts"))
    check("App handles plan-file events", "case 'plan-file':" in read("src/ui/App.tsx"))

    # Safety: shell-free commands, filtered environment, no Desktop paths.
    print("\nsafety")
    exec_source = read("src/tools/exec.ts")
    check("commands spawn with shell: false", "shell: false" in exec_source)
    check("child processes use the filtered environment", "buildChildEnv" in exec_source)
    source_hits = []
    for path in sorted((ROOT / "src").rglob("*.ts*")):
        text = read(str(path.relative_to(ROOT)))
        if "shell: true" in text:
            source_hits.append(str(path.relative_to(ROOT)))
    check("no source file spawns with shell: true", len(source_hits) == 0, ", ".join(source_hits))
    desktop_hits = []
    for path in sorted((ROOT / "src").rglob("*.ts*")):
        text = read(str(path.relative_to(ROOT)))
        if "Desktop" in text:
            desktop_hits.append(str(path.relative_to(ROOT)))
    check("no source file points at Desktop", len(desktop_hits) == 0, ", ".join(desktop_hits))

    # Behavioural proof against the compiled app.
    print("\ntests")
    suites = [
        "planFile.test.js",
        "safety.test.js",
        "agents.test.js",
        "routing.test.js",
        "round10.test.js",
        "logo.test.js",
        "round12.test.js",
        "round14.test.js",
        "round15.test.js",
        "round16.test.js",
        "round17.test.js",
        "update.test.js",
    ]
    ok, summary = run_node_tests(suites)
    check("plan-file, safety, README and splash suites pass", ok, summary)

    print("")
    if failures:
        print("FAILED: %d check(s), %d passed" % (len(failures), passed))
        return 1
    print("All %d checks passed." % passed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
