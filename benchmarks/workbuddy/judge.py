"""Development only. Run the pinned Office rule verifier offline on macOS."""
import ast
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import tomllib
import xml.etree.ElementTree as ET
from pathlib import Path

from office import DATASET, TASKS, dataset, digest, install, public_task, snapshot


def score_from(logs):
    # Never mistake a broken judge for a zero-quality submission.
    xml = ET.parse(logs / "results.xml")
    if (xml.find(".//testcase") is None or xml.find(".//error") is not None
            or xml.find(".//testcase[@name='pytest_results_missing']") is not None):
        raise ValueError("Rule verifier could not evaluate submission")
    score = json.loads((logs / "score.json").read_bytes())
    if score.get("test_status", score.get("status")) in ("build_error", "judge_error"):
        raise ValueError("Verifier reported an infrastructure failure")
    value = next((score[k] for k in ("reward", "overall", "test_pass_rate") if k in score), None)
    if value is None and score.get("tests_total") and "tests_passed" in score:
        value = score["tests_passed"] / score["tests_total"]
    if type(value) not in (float, int) or not 0 <= value <= 1:
        raise ValueError("Missing normalized reward")
    return value


def prepare(root, archive, task):
    prefix = f"{DATASET}/tasks/{task}/"
    with dataset(archive) as bundle:
        for item in bundle:
            if not item.name.startswith(prefix + "tests/") or item.isdir():
                continue
            relative = Path(item.name.removeprefix(prefix))
            if not item.isfile() or ".." in relative.parts:
                raise ValueError("Unexpected verifier member")
            dest = root / relative
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(bundle.extractfile(item).read())
        # Only load the two command templates from the hash-pinned archive.
        tree = ast.parse(bundle.extractfile(DATASET + "/shared/verifier/rule.py").read())
    tree.body = [node for node in tree.body if isinstance(node, ast.FunctionDef)
                 and node.name in ("prepare_command", "_rule_command")]
    templates = {"__builtins__": {"str": str}}
    exec(compile(tree, "<office-rule>", "exec"), templates)
    manifest = tomllib.loads((root / "tests/verifier.toml").read_text())
    if manifest["run"]["cwd"] != "/workspace":
        raise ValueError("Unknown verifier layout")

    def relocate(value):
        return re.sub(r"(?<![\w./-])/(workspace|tests|logs)(?![\w-])", lambda m: str(root) + m[0], value)

    for file in (root / "tests/grading").rglob("*.py"):
        file.write_text(relocate(file.read_text()))
    scripts = [templates["prepare_command"](), templates["_rule_command"](manifest["run"]["command"])]
    return list(map(relocate, scripts)), {k: relocate(v) for k, v in manifest["env"].items()}


def run_rule(archive, task, delivery, expected, destination):
    if sys.platform != "darwin" or task not in TASKS or not re.fullmatch(r"[/\w.-]+", str(destination)):
        raise ValueError("Use a private macOS run directory with a simple absolute path")
    _, files, output, _ = public_task(archive, task)
    actual = snapshot(delivery)
    actual.pop("AGENTS.md", None)
    if actual != expected:
        raise ValueError("Delivery changed after execution")
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination) as temp:
        root = Path(temp)
        work = root / "workspace"
        # Reconstruct the public inputs, including the original draft. Never
        # execute files that an Agent could have planted on the Python path.
        for name in set(files) | set(expected):
            if name != output and (name not in files or expected.get(name) != digest(files[name])):
                raise ValueError("Unexpected change outside the requested deliverable")
        if output in expected:
            files[output] = (delivery / output).read_bytes()
        else:
            files.pop(output, None)
        if {k: digest(v) for k, v in files.items()} != expected:
            raise ValueError("Submission changed during grading")
        install(work, files)
        (work / "output").mkdir(exist_ok=True)
        logs = root / "logs/verifier"
        logs.mkdir(parents=True)
        scripts, env = prepare(root, archive, task)
        scratch = root / "tmp"
        scratch.mkdir()
        env.update(HOME=str(scratch), TMPDIR=str(scratch), PYTHONDONTWRITEBYTECODE="1",
                   PATH=f"{sys.prefix}/bin:/usr/bin:/bin", PYTEST_DISABLE_PLUGIN_AUTOLOAD="1",
                   PYTHONNOUSERSITE="1", LANG="en_US.UTF-8")
        paths = [root, sys.prefix, sys.base_prefix, "/usr", "/bin", "/System", "/dev",
                 "/Library/Developer", "/private/etc", "/opt/homebrew/opt", "/opt/homebrew/Cellar"]
        read = " ".join(f"(subpath {json.dumps(str(p))})" for p in paths)
        write = " ".join(f"(subpath {json.dumps(str(p))})" for p in [logs, scratch, work])
        policy = f'''(version 1)(deny default)(import "system.sb")(deny network*)
          (allow process-fork process-exec signal sysctl-read file-read-metadata)
          (allow file-read* {read})(allow file-write* (literal "/dev/null") {write})'''
        for script in scripts:
            with subprocess.Popen(["/usr/bin/sandbox-exec", "-p", policy, "/bin/bash", "-c", script],
                                  env=env, cwd=work, start_new_session=True,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as proc:
                try:
                    if proc.wait(timeout=120):
                        raise RuntimeError("Rule verifier failed")
                finally:
                    if proc.poll() is None:
                        os.killpg(proc.pid, signal.SIGKILL)
        value = score_from(logs)
        logs.rename(destination / "verifier")
        return value
