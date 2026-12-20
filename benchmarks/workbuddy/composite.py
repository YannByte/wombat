"""Run the pinned Office LLM judge and audit its results without calling a model again."""
import hashlib
import json
import os
import signal
import subprocess
import tempfile
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit

from llm_worker import category
from environment import file_hash, native_agent
from office import DATASET, TASKS, dataset, digest, install

REVISION = "a4ef69ca0615a40b442c8f162361ab504b51bc4f"
SOURCE = "49796704d304ed04dfcd00d0178e2089a3fb5a1ea706a341b8ae04f194c13a46"
PREFIX = "WORKBUDDY_VERIFIER_LLM_"


def judge_profile():
    route = os.environ.get("WOMBAT_BENCH_JUDGE", "codex")
    if route == "codex":
        binary = native_agent()
        return dict(provider=route, model=os.environ.get("WOMBAT_BENCH_JUDGE_MODEL") or "gpt-6.3-astra",
                    effort="high", speed="fast", binarySha256=file_hash(binary), framework=REVISION)
    url, key, model = (os.environ.get(PREFIX+k, "").strip() for k in ("BASE_URL", "API_KEY", "MODEL"))
    dest = urlsplit(url)
    if (route != "gateway" or not (key and model and dest.hostname) or dest.username or dest.password
            or dest.query or dest.fragment or not (dest.scheme == "https" or
            dest.scheme == "http" and dest.hostname in ("localhost", "127.0.0.1", "::1"))):
        raise ValueError("Configure codex or an independent WORKBUDDY_VERIFIER_LLM_ gateway")
    return dict(provider=route, model=model, endpointSha256=digest(url.encode()), framework=REVISION)


def framework():
    directory = os.environ.get("WOMBAT_WORKBUDDY_HOME")
    if not directory:
        raise ValueError("Set WOMBAT_WORKBUDDY_HOME to WorkBuddy-Bench " + REVISION)
    home = Path(directory).resolve(strict=True)
    python = home / ".venv/bin/python"
    files = sorted((home / "src/workbuddy_bench").rglob("*.py"))
    h = hashlib.sha256()
    for f in files:
        h.update(f.relative_to(home).as_posix().encode() + b"\0" + hashlib.sha256(f.read_bytes()).digest())
    if h.hexdigest() != SOURCE or not python.is_file():
        raise ValueError("Unexpected WorkBuddy framework or missing .venv for " + REVISION)
    return python, home / "src"


def judge_inputs(logs):
    # Only the verified manifest and its extracted text may reach the external judge.
    def read(name):
        path = logs / name
        if (not name or Path(name).is_absolute() or ".." in Path(name).parts or path.is_symlink()
                or path.resolve() != path or not path.is_file() or path.stat().st_size > 16*1024**2):
            raise ValueError("Invalid WorkBuddy evidence path")
        return path.read_bytes()

    files = {name: read(name) for name in ("artifact_manifest.json", "score.json", "reward.json")}
    records = json.loads(files["artifact_manifest.json"])["artifacts"]
    if not records:
        raise ValueError("Missing WorkBuddy artifacts")
    for entry in records:
        name = entry.get("text_path", "")
        if entry.get("extract_status") != "ok" or not name.startswith(("artifact_text/", "judge_evidence/")):
            raise ValueError("Missing WorkBuddy artifact text")
        files[name] = read(name)
        if digest(files[name]) != entry.get("sha256"):
            raise ValueError("WorkBuddy artifact changed")
    return files


def office_config(archive, task):
    import yaml
    with dataset(archive) as bundle:
        config = yaml.safe_load(bundle.extractfile(f"{DATASET}/tasks/{task}/tests/judge.yaml"))
        scoring = bundle.extractfile(f"{DATASET}/shared/verifier/scoring.py").read()
    # This pure finalizer comes from the SHA-256 pinned Office bundle, never the submission.
    namespace = {}
    exec(compile(scoring, "<office-scoring>", "exec"), namespace)
    return config, namespace["finalize_score"]


class JudgeFailure(RuntimeError):
    def __init__(self, reason, usage=None):
        super().__init__("Office judge failed: " + reason)
        self.reason = reason
        self.usage = usage or {}


def worker_usage(work, exit_code):
    status = work/"worker-status.json"
    usage = json.loads(status.read_bytes()) if status.is_file() else {}
    if exit_code:
        codes = ", ".join(sorted(usage.get("errors", {}))) or "WORKER_EXIT"
        raise JudgeFailure(f"{codes} (exit {exit_code})", usage)
    return usage


def run_judge(archive, task, logs, profile):
    if profile != judge_profile() or task not in TASKS:
        raise ValueError("Judge configuration changed")
    python, source = framework()
    wanted = {"dataset.toml", *(f"tasks/{task}/"+s for s in (
        "instruction.md", "task.toml", "tests/judge.yaml", "tests/verifier.toml"))}
    with tempfile.TemporaryDirectory(prefix="office-judge-") as tmp, dataset(archive) as bundle:
        root = Path(tmp).resolve()
        for item in bundle:
            rel = item.name.removeprefix(DATASET+"/")
            if rel in wanted or (rel.startswith("shared/verifier/") and rel.endswith(".py")):
                if not item.isfile() or not (root/rel).resolve().is_relative_to(root):
                    raise ValueError("Invalid Office verifier file")
                (root/rel).parent.mkdir(parents=True, exist_ok=True)
                (root/rel).write_bytes(bundle.extractfile(item).read())
        work = root / "verifier"
        install(work, judge_inputs(logs))
        env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TMPDIR", "HTTPS_PROXY", "HTTP_PROXY",
               "ALL_PROXY", "NO_PROXY", "NODE_USE_ENV_PROXY") if k in os.environ}
        env[PREFIX+"MODEL"] = profile["model"]
        if profile["provider"] == "codex":
            env["WB_JUDGE_CODEX"] = str(native_agent())
            for k in ("CODEX_HOME", "CODEX_API_KEY", "OPENAI_API_KEY"):
                if k in os.environ:
                    env[k] = os.environ[k]
        else:
            for k in ("BASE_URL", "API_KEY"):
                env[PREFIX+k] = os.environ[PREFIX+k]
        worker = Path(__file__).with_name("llm_worker.py").resolve()
        proc = subprocess.Popen([python, "-IB", worker, source, root/"tasks"/task, work], cwd=root, env=env,
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                start_new_session=True)
        try:
            proc.wait(timeout=1800)
        except BaseException as exc:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
            if isinstance(exc, subprocess.TimeoutExpired):
                raise JudgeFailure("WORKER_TIMEOUT") from None
            raise
        usage = worker_usage(work, proc.returncode)
        report = work/"llm_judge.json"
        if not report.is_file() or report.stat().st_size > 4*1024**2:
            raise JudgeFailure("MISSING_OR_OVERSIZED_REPORT", usage)
        result = json.loads(report.read_bytes())
        if result.get("model") != profile["model"] or result.get("task") != task or result.get("status") != "completed":
            raise ValueError("Incomplete Office LLM judge result")
        # Do not persist transport exceptions or raw repair responses.
        for row in result["rubrics"]:
            for key in ("raw_response", "repair_error"):
                row.pop(key, None)
            if row.get("error_type"):
                if row["error_type"] == "api_error" and profile["provider"] == "gateway":
                    code = category(row.get("reason", ""))
                    errors = usage.setdefault("errors", {})
                    errors[code] = errors.get(code, 0) + 1
                row["reason"] = row["error_type"]
        return {"usage": usage, **{key: result[key] for key in ("rubrics", "score_merge", "llm_judge",
                                            "llm_rubrics_passed", "llm_rubrics_total")}}


def combined_score(archive, task, rule, result):
    config, finalize = office_config(archive, task)
    rubrics = config["llm_judge"]
    ids = [r["id"] for r in rubrics["rubrics"]]
    rows = result["rubrics"]
    merge = config["score_merge"]
    if (rubrics["method"] != "rubric_binary_mean" or not ids or [r["id"] for r in rows] != ids
            or result["score_merge"] != merge or result["llm_rubrics_total"] != len(ids)):
        raise ValueError("WorkBuddy rubric or weight mismatch")
    for r in rows:
        if (r.get("error_type") not in (None, "api_error", "format_error")
                or (r.get("error_type") and r["verdict"] != "fail")
                or r["verdict"] not in ("pass", "fail") or type(r["score"]) not in (float, int)
                or r["score"] != int(r["verdict"] == "pass")):
            raise ValueError("Incomplete or invalid rubric verdict: " + r["id"])
    if all(r.get("error_type") == "api_error" for r in rows):
        raise JudgeFailure(", ".join(sorted(result.get("usage", {}).get("errors", {}))) or "ALL_REQUESTS_FAILED", result.get("usage"))
    passed = sum(r["verdict"] == "pass" for r in rows)
    llm = round(passed / len(ids), 4)
    if result["llm_rubrics_passed"] != passed or result["llm_judge"] != llm:
        raise ValueError("Inconsistent WorkBuddy rubric score")
    score = SimpleNamespace(reward=rule, numeric=dict(test_pass_rate=rule, llm_judge=llm),
                            diagnostics={}, metadata={}, test_status="", judge_results=[])
    merged = finalize(score, None, None, merge).metadata["score_merge"]
    if not merged["applied"]:
        raise ValueError("WorkBuddy did not merge the two scores")
    return dict(merged, rubricsPassed=passed, rubricsTotal=len(ids),
                rubricErrors=sum(bool(r.get("error_type")) for r in rows))
