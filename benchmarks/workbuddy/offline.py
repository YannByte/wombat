"""Run Office and Code rule commands in a network-denied macOS sandbox, with relocated paths."""
import ast
import base64
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tomllib

import container as driver


def python_paths():
    # Homebrew's venv interpreter and dependent libraries cross both roots.
    roots = [sys.prefix, sys.base_prefix]
    if Path(sys.executable).resolve().is_relative_to("/opt/homebrew/Cellar"):
        roots.extend(["/opt/homebrew/opt", "/opt/homebrew/Cellar"])
    return list(dict.fromkeys(roots))


def code_grade(manifest, templates, relocate, policy, logs, work, env):
    family = manifest["family"]
    import subprocess
    template = {"script_verifier": "_script_verifier_command",
                "repo_understanding": "_repo_understanding_command",
                "pytest_injected": "_pytest_injected_command"}.get(family)
    driver.require(template and template in templates, "dependencies")
    try:
        for name in ["prepare_command", template]:
            command_text = templates[name](manifest["run"]["command"]) if name == "_pytest_injected_command" else templates[name]()
            script = relocate(command_text).replace("/tmp/verifier_wall_time", env["TMPDIR"] + "/verifier_wall_time")
            command = ["/usr/bin/sandbox-exec", "-p", policy, "/bin/bash", "-c", script]
            outcome = subprocess.run(command, env=env, cwd=work, timeout=120, stdout=subprocess.DEVNULL)
            driver.require(outcome.returncode == 0, "judge")
        path = logs / "reward.json"
        driver.require(not path.is_symlink() and path.stat().st_size <= 4194304, "judge")
        reward = json.loads(path.read_text())
        if family == "pytest_injected":
            # The numeric reward alone loses build_error and missing-test information.
            output = (logs / "test_output.txt").read_text(errors="replace")
            driver.require(not any(label in output for label in (
                "ModuleNotFoundError:", "PackageNotFoundError:", "ERROR collecting")), "dependencies")
            score = json.loads((logs / "score.json").read_text())
            driver.require(isinstance(score, dict) and score.get("test_status") in
                           ("full_pass", "partial_pass", "no_pass") and score.get("tests_total", 0) > 0, "judge")
            driver.require(isinstance(reward, dict) and reward.get("overall") == score.get("overall"), "score")
    except subprocess.TimeoutExpired as error:
        raise ValueError("timeout") from error
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise ValueError("judge") from error
    driver.require(isinstance(reward, dict) and reward.get("test_status") not in
                   ("build_error", "judge_error", "error", "timeout"), "judge")
    value = reward.get("overall")
    driver.require(type(value) in (int, float) and 0 <= value <= 1, "score")
    return {"score": value}


def stage_scorer(source, root):
    # WorkBuddy Code v1.0 ships a separate scoring module for injected pytest.
    # Keep it out of the submitted workspace and fail if it cannot be loaded.
    scorer = source / "environment/scorer.py"
    driver.require(not scorer.is_symlink() and scorer.is_file() and
                   scorer.resolve().is_relative_to(source.resolve()) and
                   (root / "tests/gold.patch").is_file(), "dependencies")
    (root / "environment").mkdir()
    shutil.copyfile(scorer, root / "environment/scorer.py")


def grade(req, root):
    source = Path(req["task"])
    tests = root / "tests"
    shutil.copytree(source / "tests", tests)
    logs = root / "logs/verifier"
    logs.mkdir(parents=True)
    work = root / "workspace"
    driver.workspace(source / "environment/workspace.tar.gz")
    links = driver.source_links() if source.parents[1].name == "wb-bench-code-v1.0" else {}
    modes = {str(f.relative_to(work)): f.stat().st_mode & 0o777 for f in work.rglob("*")
             if f.is_file() and not f.is_symlink() and ".git" not in f.relative_to(work).parts}
    for child in work.iterdir():
        if child.name != ".git":
            shutil.rmtree(child) if not child.is_symlink() and child.is_dir() else child.unlink()
    (work / "output").mkdir()
    for name, data in req["files"].items():
        path = Path(name)
        driver.require(not path.is_absolute() and ".." not in path.parts and
                       path.parts[0] not in (".git", "AGENTS.md"), "path")
        file = work / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(base64.b64decode(data, validate=True))
        if name in modes:
            file.chmod(modes[name])
    # Recreate immutable archive links last. Never write a submitted file through a link.
    for name, value in links.items():
        target = work / name
        driver.require(not target.exists() and not target.is_symlink(), "link")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.symlink_to(value)
    driver.require(driver.source_links() == links, "link")
    # Only pure command templates from the checksum-pinned archive.
    rules = (source.parents[1] / "shared/verifier/rule.py").read_text()
    node = ast.parse(rules)
    code = source.parents[1].name == "wb-bench-code-v1.0"
    names = ("_script_verifier_command", "_repo_understanding_command", "_pytest_injected_command",
             "_parse_pytest_results_snippet", "_score_pytest_results_snippet") if code else ("_rule_command",)
    node.body = [n for n in node.body if isinstance(n, ast.FunctionDef)
                 and n.name in ("prepare_command", *names)]
    templates = {"__builtins__": {"str": str}}
    exec(compile(node, "<rule-templates>", "exec"), templates)
    manifest = tomllib.loads((tests / "verifier.toml").read_text())
    driver.require(manifest["run"]["cwd"] == "/workspace", "judge")

    injected = code and manifest["family"] == "pytest_injected"
    if injected:
        stage_scorer(source, root)

    def relocate(text):
        if injected:
            text = text.replace('SCORER="/environment/scorer.py"', f'SCORER="{root}/environment/scorer.py"')
        return re.sub(r"(?<![\w./-])/(workspace|logs|tests)(?![\w-])",
                      lambda m: str(root) + m[0], text)

    for file in (tests if code else tests / "grading").rglob("*.py"):
        driver.require(not file.is_symlink() and file.resolve().is_relative_to(tests), "path")
        file.write_text(relocate(file.read_text()))
    for name in ["tmp", "home"]:
        (root / name).mkdir()
    env = {"HOME": str(root / "home"), "TMPDIR": str(root / "tmp"),
           "PATH": f"{sys.prefix}/bin:/usr/bin:/bin", "PYTHONDONTWRITEBYTECODE": "1",
           "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1", "GIT_CONFIG_NOSYSTEM": "1"}
    for key, value in manifest.get("env", {}).items():
        driver.require(key.startswith("WB_"), "judge")
        env[key] = relocate(value)
    if code:
        env["PYTHONPATH"] = os.pathsep.join([str(work), str(work / "src")])
    access = [str(root), *python_paths(), "/usr", "/bin", "/System", "/Library/Developer",
              "/Applications/Xcode.app", "/private/etc", "/dev"]
    policy = """(version 1)(deny default)(import "system.sb")(deny network*)
        (allow process-fork process-exec signal sysctl-read file-read-metadata)
        (allow file-read* """ + " ".join("(subpath " + json.dumps(item) + ")" for item in access) + """)
        (allow file-write* (literal "/dev/null") """ + " ".join(
        "(subpath " + json.dumps(str(root / name)) + ")" for name in ["workspace", "logs", "tmp", "home"]) + ")"
    if code:
        return code_grade(manifest, templates, relocate, policy, logs, work, env)
    scripts = [templates["prepare_command"](), templates["_rule_command"](manifest["run"]["command"])]
    commands = [["/usr/bin/sandbox-exec", "-p", policy, "/bin/bash", "-c", relocate(script)] for script in scripts]
    return driver.run_rules(commands, logs, work, env)
