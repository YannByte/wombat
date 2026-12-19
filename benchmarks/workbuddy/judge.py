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

from evidence import trajectory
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
    cases = xml.findall(".//testcase")
    passed = sum(c.find("failure") is None for c in cases)
    total = len(cases)
    if xml.find(".//skipped") is not None or any(c.get("name", "").endswith(
            ("evaluator_runtime_error]", "eval_core_import_failed]", "evaluator_emitted_no_checks]")) for c in cases):
        raise ValueError("Incomplete rule verifier results")
    value = round(passed / total, 4)
    for record in [score, json.loads((logs / "reward.json").read_bytes())]:
        if (record.get("tests_total") != total or record.get("tests_passed") != passed
                or not any(k in record for k in ("reward", "overall", "test_pass_rate"))
                or any(type(record[k]) not in (int, float) or record[k] != value
                       for k in ("reward", "overall", "test_pass_rate") if k in record)):
            raise ValueError("Inconsistent rule score and test results")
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
    env = {k: relocate(v) for k, v in manifest["env"].items()}
    if task == "monitoring-weekly-draft-followup":
        # The v1.0 pytest entry omits trajectory_log. Supply the evaluator's native
        # parameters without changing eval_core, its checks or its scoring weights.
        adapter = root / "tests/grading/test_verify.py"
        source = adapter.read_text()
        hook = 'kwargs["final_response"] = final_path.read_text(encoding="utf-8") if final_path.exists() else ""'
        if source.count(hook) != 1:
            raise ValueError("Unknown Office evaluator entry")
        adapter.write_text(source.replace(hook, 'kwargs.update(final_response=os.environ["WB_REPLY"], '
                                               'trajectory_log=os.environ["WB_ACTIONS"])'))
        env.update(WB_BENCH_CASE_DIR=str(root / "original"), WB_REPLY=str(root / "reply.txt"),
                   WB_ACTIONS=str(root / "actions.jsonl"))
    return list(map(relocate, scripts)), env


def run_rule(archive, task, delivery, expected, destination, details):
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
        if task == "monitoring-weekly-draft-followup":
            install(root / "original", files)
            if not isinstance(details.get("response"), str) or not details["response"].strip():
                raise ValueError("Missing final response")
            (root / "reply.txt").write_text(details["response"])
            (root / "actions.jsonl").write_text(trajectory(details))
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
        if task == "monitoring-weekly-draft-followup":
            audit = json.loads((logs / "eval_result.json").read_bytes())["checks"]
            checks = {check["name"]: check for check in audit}
            if (not checks["preflight_gold_public_snapshot_matches_current_public_inputs"]["passed"]
                    or not checks["trajectory_log_required_and_provided"]["passed"]
                    or not re.search(r"parsed_actions=[1-9]", checks["trajectory_log_required_and_provided"]["detail"])
                    or sum(name.startswith("final_response_mentions_") for name in checks) != 3):
                raise ValueError("Verifier did not receive the original snapshot, actions and reply")
        value = score_from(logs)
        logs.rename(destination / "verifier")
        return value
