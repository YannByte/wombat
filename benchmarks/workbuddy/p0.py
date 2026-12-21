"""P0 runner. Use only public Wombat requests."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from office import DATASET, SHA256, TASKS, digest, install, public_task, snapshot
from judge import run_rule, score_from
from composite import JudgeFailure, combined_score, framework, judge_inputs, judge_profile, run_judge
from evidence import evidence
from environment import cli, trial_environment, bind_build, dsh_route

EXECUTORS = {"dsh": dsh_route() + "/deepseek-flash", "codex": "gpt-6.1-terra"}
IMPROVER = "gpt-6.3-astra"
DEFAULT_TRIAL_TIMEOUT_MS = 180000
REPO = Path(__file__).resolve().parents[2]


def save(file, value):
    tmp = file.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(file)


def call(root, name, *args, requires=()):
    path = root / (name + ".json")
    inputs = [digest(Path(args[i + 1]).read_bytes()) for i, arg in enumerate(args)
              if arg in ("--criteria-file", "--baseline-file", "--options-file")]
    command, build = cli()
    if build != json.loads((root.parent / "environment.json").read_bytes())["cli"]:
        raise ValueError("CLI build changed during the experiment")
    key = digest(json.dumps([build, args, inputs]).encode())
    if args[1] != "status" and path.exists():
        record = json.loads(path.read_bytes())
        if record["request"] != key:
            raise ValueError("Request changed. Use a new run directory.")
        prior = record["response"]
        if name != "exploration" or prior.get("status") != "paused" or prior.get("reason") != "ROLE_TIMEOUT":
            return prior
        # Reuse the frozen request and segment. A replay cannot spend twice.
        args = ("improve", "resume", "--exploration-id", prior["explorationId"],
                "--segment-id", prior["segmentId"])
    env = {k: v for k, v in os.environ.items() if not k.startswith(
        ("WORKBUDDY_VERIFIER_LLM_", "WOMBAT_BENCH_JUDGE", "WOMBAT_WORKBUDDY_HOME"))}
    env["WOMBAT_DATA_HOME"] = str(root.parent / "data")
    if requires:
        env.update(trial_environment(requires))
    process = subprocess.run([*command, *args, "--json"], stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, env=env, timeout=2000, cwd=root / "project")
    result = json.loads(process.stdout)
    if process.returncode:
        raise RuntimeError(result.get("error"))
    if name == "exploration" and (result["status"] == "stopped" or
                                  (result["status"] == "paused" and result.get("reason") == "ROLE_TIMEOUT")):
        save(path, {"request": key, "response": result})
        if not delivered(result):
            journal = call(root, "selection", "explore", "status", "--baseline-file", str(root/"reference.json"))
            for i, attempt in enumerate(a for b in journal["batches"] for a in b["attempts"]):
                ref = attempt.get("probe")
                if ref:
                    call(root, f"proposal-{i}", "eval", "status", "--evaluation-id", ref["evaluationId"],
                         "--run-id", ref["runId"])
    if name == "exploration" and result["status"] != "stopped":
        raise RuntimeError(f'Exploration {result["explorationId"]}: {result["status"]} {result.get("reason", "")}')
    save(path, {"request": key, "response": result})
    return result


def execution_options(agent):
    options = ["--agent", agent, "--model", EXECUTORS[agent]]
    if agent == "codex":
        options.extend(["--effort", "medium", "--speed", "fast"])
    return options


def verify_execution(actual, agent):
    if agent == "codex":
        valid = actual == dict(agent=agent, model=EXECUTORS[agent], effort="medium", serviceTier="priority")
    else:
        valid = (isinstance(actual, dict) and actual.get("agent") == agent
                 and actual.get("model") == EXECUTORS[agent] and "serviceTier" not in actual)
    if not valid:
        raise ValueError("Unconfirmed execution settings")


def improve(root, archive, agent, trial_timeout_ms=DEFAULT_TRIAL_TIMEOUT_MS):
    prompt, files, output, category = public_task(archive, root.name)
    project = root / "project"
    install(project, files)
    options = root / "options.json"
    save(options, {"domain": "office", "category": category})
    criteria = root / "criteria.json"
    save(criteria, [dict(kind="artifact", id="deliver", purpose="preserve", path=output),
                    dict(kind="content", id="quality", purpose="improve", path=output,
                         rubric="Check the delivery against the original request and supplied sources.")])
    requires = ["python3"]
    if any(name.lower().endswith(".pdf") for name in files):
        requires.append("pdftotext")
    item = call(root, "case", "case", "create", "--target", "AGENTS.md", "--title", root.name,
                "--prompt=" + prompt, "--input-mode", "frozen_fixture", "--criteria-file", str(criteria.resolve()),
                *["--requires=" + name for name in requires], *["--input=" + file for file in sorted(files)])["item"]
    plan = call(root, "plan", "improve", "plan", "--case-id", item["caseId"], "--revision", item["revision"],
                *execution_options(agent), "--reviewer-agent", "codex",
                "--reviewer-model", IMPROVER, "--reviewer-effort", "high", "--reviewer-speed", "fast",
                "--improver-agent", "codex", "--improver-model", IMPROVER, "--improver-effort", "high",
                "--improver-speed", "fast", "--goal=Improve task completion without changing the original requirements.",
                "--options-file", str(options.resolve()), "--steps", "1", "--trial-timeout-ms", str(trial_timeout_ms),
                "--max-sessions", "24", "--timeout-ms", "1800000", requires=requires)["plan"]
    if plan["status"] != "ready":
        raise RuntimeError(plan.get("capabilityGap", plan["status"]))
    if (not plan.get("probeOnly") or plan["trialTimeoutMs"] != trial_timeout_ms
            or plan["agent"] != agent or plan["model"] != EXECUTORS[agent]
            or (plan.get("effort"), plan.get("speed")) != (("medium", "fast") if agent == "codex" else (None, None))
            or plan.get("reviewerAgent") != "codex"
            or plan["reviewerModel"] != IMPROVER or plan["reviewerEffort"] != "high"
            or plan["reviewerSpeed"] != "fast"):
        raise ValueError("Unexpected trial conditions")
    run = call(root, "baseline", "eval", "run", "--evaluation-id", plan["evaluationId"], "--request-id", "p0",
               requires=requires)["run"]
    if run["status"] != "completed" or not run.get("baseline"):
        raise RuntimeError((run["status"], run.get("reason")))
    verify_execution(run["trials"][0].get("actual"), agent)
    reference = root / "reference.json"
    save(reference, run["baseline"])
    result = call(root, "exploration", "improve", "start", "--baseline-file", str(reference.resolve()),
                  "--request-id", "p0", requires=requires)
    print(root.name, result["status"], result.get("reason"), flush=True)
    return run, result


def delivered(result):
    selection = result.get("selection") or {}
    selected = selection.get("selected")
    return (result.get("status") == "stopped" and result.get("reason") == "DELIVERY_SELECTED"
            and bool(selected) and selection.get("pool") == [selected])


def response(root, name):
    path = root / (name + ".json")
    return json.loads(path.read_bytes())["response"] if path.is_file() else {}


def attempts(run, task):
    # The original always stays in place. Never select a run by score.
    roots = [run/task]
    for retry in sorted((run/"retries"/task).glob("run-*")):
        if retry.is_symlink() or not retry.is_dir():
            raise ValueError("Invalid retry directory")
        roots.append(retry/task)
    return roots


def new_attempt(run, task, agent):
    history = attempts(run, task)
    previous = history[-1]
    result = response(previous, "exploration")
    if (result.get("status") != "stopped" or result.get("reason") != "NO_DELIVERY"
            or (result.get("selection") or {}).get("selected") or (previous/"scores").exists()):
        raise ValueError("Retry only a terminal NO_DELIVERY. Resume paused work or repeat compare instead.")
    retry = run/"retries"/task/f"run-{len(history):06d}"
    retry.mkdir(parents=True)
    bind_build(retry, agent)
    save(retry/"origin.json", dict(task=task, prior=str(previous), explorationId=result["explorationId"],
                                   reason=result["reason"], gaps=result.get("gaps", [])))
    return retry/task


def check_round(roots):
    # All decisions must be final before any external score is visible.
    for task, root in roots.items():
        result = response(root, "exploration")
        if result.get("status") != "stopped":
            raise ValueError(f"{task}: finish all explorations before scoring")
        live = call(root, "selection", "explore", "status", "--baseline-file", str((root/"reference.json").resolve()))
        if (live.get("status") != "stopped" or live.get("explorationId") != result["explorationId"]
                or live.get("selection") != result.get("selection") or live.get("reason") != result.get("reason")):
            raise ValueError(f"{task}: inconsistent exploration checkpoint")


def confirm_attempts(root, journal):
    calls = [c for batch in journal["batches"] for c in batch["calls"] if c["status"] == "accepted"]
    attempts = [a for batch in journal["batches"] for a in batch["attempts"]]
    if (sorted(c["role"] for c in calls) != ["composer", "proposer", "proposer"]
            or any(c.get("agent") != "codex" for c in calls)
            or any((c["model"], c["effort"], c["speed"]) != (IMPROVER, "high", "fast") for c in calls)
            or sorted(c["ownerAttemptId"] for c in calls) != sorted(a["attemptId"] for a in attempts)):
        raise ValueError("Incomplete step or unexpected improvement settings")
    for i, attempt in enumerate(attempts):
        if attempt["role"] != "proposal" or not attempt.get("probe"):
            continue
        ref = attempt["probe"]
        current = call(root, f"proposal-{i}", "eval", "status", "--evaluation-id", ref["evaluationId"],
                       "--run-id", ref["runId"])
        trial, = [t for t in current["run"]["trials"] if t["trialId"] == ref["trialId"]]
        if (current["run"]["probe"]["reference"] != ref or current["plan"]["revision"] != attempt["revision"]
                or trial["trace"]["harness"]["status"] != "observed"):
            raise ValueError("Proposal Harness loading unconfirmed")


def freeze(root, archive):
    # Scoring must never dispatch a missing task or reuse a cached status.
    _, inputs, _, _ = public_task(archive, root.name)
    if snapshot(root / "project") != {name: digest(data) for name, data in inputs.items()}:
        raise ValueError("Workspace drift before scoring")
    result = json.loads((root / "exploration.json").read_bytes())["response"]
    baseline = json.loads((root / "reference.json").read_bytes())
    live = call(root, "initial", "eval", "status", "--evaluation-id", baseline["evaluationId"],
                "--run-id", baseline["runId"])
    before = live["run"]
    if (before.get("baseline") != baseline or before["status"] != "completed"
            or live["plan"]["evaluationId"] != baseline["evaluationId"]
            or live["plan"]["project"] != str(root / "project")):
        raise ValueError("Wrong initial trial")
    journal = call(root, "selection", "explore", "status", "--baseline-file", str((root / "reference.json").resolve()))
    selection = result.get("selection")
    if (not delivered(result) or journal.get("selection") != selection
            or journal["completedSteps"] != 1 or journal["method"] != "harness2"
            or journal["baseline"] != baseline or result["source"]["baseline"] != baseline):
        raise ValueError("Incomplete or inconsistent selection")
    confirm_attempts(root, journal)
    selected = selection.get("selected")
    if selected["trialId"] == baseline["trialId"]:
        raise ValueError("No sealed composition to score")
    status = call(root, "selected", "eval", "status", "--evaluation-id", selected["evaluationId"],
                  "--run-id", selected["runId"])
    plan, run = status["plan"], status["run"]
    if (not plan.get("probeOnly") or plan["evaluationId"] != selected["evaluationId"]
            or plan["parentRun"] != {"kind": "exploration", "id": baseline["runId"]}
            or run["probe"]["reference"] != selected or run["status"] != "completed"):
        raise ValueError("Wrong selected trial")
    trial, = [t for t in run["trials"] if t["trialId"] == selected["trialId"]]
    if selection["artifacts"] != trial["artifacts"]:
        raise ValueError("Delivery differs from the selected trial")
    if plan["project"] != live["plan"]["project"] or any(
            plan.get(key) != live["plan"].get(key) for key in (
                "inputs", "snapshotSha256", "promptSha256", "interactionSha256", "isolation", "agentVersion", "trialTimeoutMs",
                "agent", "model", "speed", "effort", "reviewerAgent", "reviewerModel", "reviewerEffort", "reviewerSpeed")):
        raise ValueError("Inconsistent trial conditions")
    return result, before, run


def delivery(root, run, ref, output, agent):
    trial, = [t for t in run["trials"] if t["trialId"] == ref["trialId"]]
    verify_execution(trial.get("actual"), agent)
    if run["runId"] != ref["runId"] or trial["status"] != "completed":
        raise ValueError("Invalid execution evidence")
    artifact, = trial["artifacts"]
    path = Path(artifact["storedPath"])
    if (artifact["path"] != output or artifact["status"] not in ("new", "changed")
            or artifact["partial"] or not path.is_absolute() or path.is_symlink()
            or not path.resolve().is_relative_to((root.parent / "data").resolve())
            or not path.is_file() or path.stat().st_size > 16 * 1024**2):
        raise ValueError("Invalid delivery")
    content = path.read_bytes()
    if digest(content) != artifact["sha256"] or len(content) != artifact["bytes"]:
        raise ValueError("Delivery changed after selection")
    return content, trial


def score_files(logs):
    inputs = judge_inputs(logs)
    inputs["results.xml"] = (logs / "results.xml").read_bytes()
    return {name: digest(data) for name, data in inputs.items()}


def score_checks(logs):
    return {k: v for k, v in json.loads((logs / "score.json").read_bytes()).items()
            if k in ("tests_passed", "tests_total", "test_status")}


def bind_judge(run):
    profile = judge_profile()
    framework()
    path = run / "judge-profile.json"
    if path.exists():
        if json.loads(path.read_bytes()) != profile:
            raise ValueError("Judge changed. Use a new run directory.")
    elif any(run.glob("*/scores/*/submission.json")):
        raise ValueError("Missing judge profile")
    else:
        save(path, profile)
    return profile


@contextmanager
def measured(folder, stage):
    path = folder/"costs.json"
    records = json.loads(path.read_bytes()) if path.exists() else []
    entry = dict(stage=stage, tokens=None, calls=None)
    start = time.monotonic()
    try:
        yield entry
    except Exception as exc:
        if isinstance(exc, JudgeFailure):
            entry.update(exc.usage)
            entry["failure"] = exc.reason
        else:
            entry["failure"] = type(exc).__name__
        raise
    finally:
        entry["elapsedMs"] = round((time.monotonic()-start)*1000)
        save(path, [*records, entry])


def compare(root, archive, prepared, agent, profile):
    result, before, after = prepared
    selection = result["selection"]
    _, files, output, _ = public_task(archive, root.name)
    sides = {"baseline": (before, result["source"]["baseline"]), "selected": (after, selection["selected"])}
    scores, checks, components, submissions = {}, {}, {}, {}
    result_file = root / "result.json"
    previous = json.loads(result_file.read_bytes()) if result_file.exists() else None
    deliveries = {side: delivery(root, run, ref, output, agent) for side, (run, ref) in sides.items()}
    if deliveries["baseline"][1]["actual"] != deliveries["selected"][1]["actual"]:
        raise ValueError("Execution conditions changed")
    for side, (content, trial) in deliveries.items():
        _, ref = sides[side]
        trace = trial["trace"]
        details = evidence(root, trial)
        harness = trace["harness"]
        expected = "observed" if side == "selected" and selection.get("revision") else "absent"
        if harness["target"] != "AGENTS.md" or harness["status"] != expected:
            raise ValueError("Harness loading unconfirmed. Cannot attribute this delivery.")
        files[output] = content
        folder = root / "scores" / side
        workspace = folder / "workspace"
        install(workspace, files)
        manifest = dict(dataset=SHA256, task=root.name, seal=selection["seal"], reference=ref,
                        judge=profile, sha256=digest(content), trace=trace["detailSha256"], harness=harness)
        record = folder / "submission.json"
        logs = folder / "verifier"
        if previous is not None and (not record.is_file() or digest(record.read_bytes()) != previous["submissions"][side]):
            raise ValueError("Submission changed after scoring")
        if not logs.exists():
            if record.exists():
                raise ValueError("Missing rule evidence")
            with measured(folder, "rules"):
                run_rule(archive, root.name, workspace, snapshot(workspace), folder, details)
                save(record, dict(manifest, scores=score_files(logs)))
        saved = json.loads(record.read_bytes()) if record.is_file() else {}
        if {k: v for k, v in saved.items() if k != "llm"} != dict(manifest, scores=score_files(logs)):
            raise ValueError("Unbound score")
        rule = score_from(logs)
        if "llm" in saved:
            components[side] = combined_score(archive, root.name, rule, saved["llm"])
        else:
            with measured(folder, "judge") as entry:
                verdicts = run_judge(archive, root.name, logs, profile)
                entry.update(verdicts.get("usage", {}))
                if score_files(logs) != saved["scores"]:
                    raise ValueError("Evidence changed during judgment")
                components[side] = combined_score(archive, root.name, rule, verdicts)
                save(record, dict(saved, llm=verdicts))
        submissions[side] = digest(record.read_bytes())
        scores[side] = components[side]["overall"]
        checks[side] = score_checks(logs)
    row = dict(judge=profile, components=components, submissions=submissions,
               task=root.name, explorationId=result["explorationId"], seal=selection["seal"],
               references={key: ref for key, (_, ref) in sides.items()}, revision=selection.get("revision"),
               executor=EXECUTORS[agent], executorAgent=agent, actual=trial["actual"], improver=IMPROVER, checks=checks, **scores,
               deltaPoints=round(100*(scores["selected"]-scores["baseline"]), 6),
               sessions=result["runState"]["usage"]["sessions"])
    save(result_file, row)
    return row


def attempt_summary(run, root):
    result = response(root, "exploration")
    journal = response(root, "selection")
    if journal.get("segmentId") != result.get("segmentId"):
        journal = {}
    roles = [dict(role=c["role"], reason=c.get("reason"), status=c["status"],
                  tokens=c.get("usage", {}).get("total"), elapsedMs=c.get("elapsedMs"))
             for batch in journal.get("batches", []) for c in batch["calls"]]
    executions = {}
    for name in ["baseline", *(f.stem for f in sorted(root.glob("proposal-*.json"))), "selected"]:
        trial = response(root, name).get("run")
        if trial:
            executions.setdefault(trial["runId"], dict(source=name, elapsedMs=trial.get("elapsedMs"),
                tokens=trial.get("usage", {}).get("execution", {}).get("total")))
    scoring = {}
    for side in ("baseline", "selected"):
        path = root/"scores"/side/"costs.json"
        scoring[side] = json.loads(path.read_bytes()) if path.exists() else []
    origin = root.parent/"origin.json"
    return dict(directory=str(root.relative_to(run)), explorationId=result.get("explorationId"),
                retryOf=json.loads(origin.read_bytes())["explorationId"] if root.parent != run else None,
                status=result.get("status"), reason=result.get("reason"), gaps=result.get("gaps", []),
                delivered=delivered(result), usage=result.get("runState", {}).get("usage"),
                executions=list(executions.values()), roles=roles, scoring=scoring)


def report(root, archive=None, *, tasks=None, trial_timeout_ms=DEFAULT_TRIAL_TIMEOUT_MS):
    tasks = list(TASKS) if tasks is None else tasks
    path = root / "judge-profile.json"
    profile = json.loads(path.read_bytes()) if path.exists() else None
    rows, history, missing = [], {}, {}
    for task in tasks:
        roots = attempts(root, task)
        history[task] = [attempt_summary(root, folder) for folder in roots]
        latest = history[task][-1]
        result = roots[-1] / "result.json"
        if not result.exists():
            reason = latest["reason"] or "NO_EXPLORATION"
            if latest["delivered"]:
                reason = next((f"{side}/{entries[-1]['stage']}/{entries[-1]['failure']}"
                               for side, entries in latest["scoring"].items() if entries and "failure" in entries[-1]),
                              "NOT_SCORED")
            missing[task] = reason
        if result.exists():
            row = json.loads(result.read_bytes())
            if not profile or row.get("judge") != profile or row["task"] != task or "selected" not in row:
                raise ValueError("Task mismatch")
            for side in ("baseline", "selected"):
                folder = result.parent / "scores" / side
                raw = (folder / "submission.json").read_bytes()
                manifest = json.loads(raw)
                if digest(raw) != row["submissions"][side] or manifest["judge"] != profile:
                    raise ValueError("Submission or judge changed")
                component = combined_score(archive, task, score_from(folder / "verifier"), manifest["llm"])
                if (manifest["dataset"] != SHA256 or manifest["task"] != task or manifest["seal"] != row["seal"]
                        or manifest["reference"] != row["references"][side]
                        or manifest["sha256"] != digest((folder / "workspace" / TASKS[task]).read_bytes())
                        or manifest["scores"] != score_files(folder / "verifier")
                        or row["checks"][side] != score_checks(folder / "verifier")
                        or row["components"][side] != component or row[side] != component["overall"]):
                    raise ValueError("Score does not match the submission")
            delta = round(100 * (row["selected"] - row["baseline"]), 6)
            if row["deltaPoints"] != delta:
                raise ValueError("Inconsistent paired score")
            rows.append(row)
    complete = len(rows) == len(tasks)
    def mean(key):
        return round(sum(r[key] for r in rows)/len(rows), 6) if complete else None

    summary = dict(mode="local-development", dataset=DATASET, datasetSha256=SHA256, grading="rule+llm", judge=profile,
                   meanBaseline=mean("baseline"), meanSelected=mean("selected"),
                   missing=list(missing), missingReasons=missing, attemptHistory=history,
                   firstPassDelivered=sum(entries[0]["delivered"] for entries in history.values()),
                   formalAcceptance=False, trialTimeoutMs=trial_timeout_ms, tasks=rows, total=len(tasks), scored=len(rows),
                   paired=len(rows),
                   meanDeltaPoints=mean("deltaPoints"))
    save(root/"report.json", summary)
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if complete and summary["paired"] else 1


def bind_experiment(run, only_task, trial_timeout_ms):
    # Freeze the complete cohort before any trials. --task only distributes work within it.
    path = run/"experiment.json"
    if path.exists():
        saved = json.loads(path.read_bytes())
        if ((only_task is not None and saved["tasks"] != [only_task])
                or (trial_timeout_ms is not None and saved["trialTimeoutMs"] != trial_timeout_ms)):
            raise ValueError("Task scope or timeout changed. Use a new run directory.")
        tasks, timeout = saved["tasks"], saved["trialTimeoutMs"]
    else:
        if any(run.glob("*/case.json")) or (run/"retries").exists():
            raise ValueError("Missing experiment settings")
        tasks = [only_task] if only_task else list(TASKS)
        timeout = DEFAULT_TRIAL_TIMEOUT_MS if trial_timeout_ms is None else trial_timeout_ms
    if tasks != list(TASKS) and not (len(tasks) == 1 and tasks[0] in TASKS):
        raise ValueError("Invalid task scope")
    if type(timeout) is not int or not 1000 <= timeout <= 300000:
        raise ValueError("--trial-timeout-ms must be between 1000 and 300000")
    if not path.exists():
        save(path, dict(tasks=tasks, trialTimeoutMs=timeout))
    return tasks, timeout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=Path)
    parser.add_argument("--archive", type=Path, default=Path.home()/".cache/wombat/workbuddy"/(DATASET+".tar.gz"))
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument("--task", choices=TASKS, help="Run one task within the frozen experiment")
    scope.add_argument("--only-task", choices=TASKS, help="Limit a new experiment to this task")
    parser.add_argument("--trial-timeout-ms", type=int, help="Time per execution in ms (default 180000)")
    parser.add_argument("--retry", action="store_true", help="Start a separate attempt after terminal NO_DELIVERY")
    parser.add_argument("--executor", choices=EXECUTORS, default="dsh")
    parser.add_argument("--stage", choices=["improve","compare","report"], default="improve")
    args = parser.parse_args()
    task_filter = args.task or args.only_task
    if args.retry and (not task_filter or args.stage != "improve"):
        parser.error("--retry requires --stage improve --task TASK")
    os.umask(0o077)
    run = args.run.resolve()
    if run.is_relative_to(REPO):
        raise ValueError("Choose a private run directory outside the repository")
    run.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (run / "environment.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        bind_build(run, args.executor)
        tasks, timeout = bind_experiment(run, args.only_task, args.trial_timeout_ms)
        if task_filter and task_filter not in tasks:
            raise ValueError("Task outside the frozen experiment")
        if args.retry:
            new_attempt(run, task_filter, args.executor)
        roots = {task: attempts(run, task)[-1] for task in tasks}
        for root in roots.values():
            if root.parent != run:
                bind_build(root.parent, args.executor)
        for root in roots.values():
            plan = response(root, "plan").get("plan")
            if plan and plan.get("trialTimeoutMs") != timeout:
                raise ValueError("Trial timeout differs from frozen experiment")
        if args.stage == "compare":
            check_round(roots)
            profile = bind_judge(run)
    if args.stage == "report":
        return report(run, args.archive, tasks=tasks, trial_timeout_ms=timeout)
    blocked = False
    for task in [task_filter] if task_filter else tasks:
        root = roots[task]
        try:
            root.mkdir(mode=0o700, exist_ok=True)
            with (root / "run.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if args.stage == "compare":
                    result = response(root, "exploration")
                    if not delivered(result):
                        print(task, result.get("reason"), result.get("gaps", []), file=sys.stderr)
                        blocked = True
                        continue
                    row = compare(root, args.archive, freeze(root, args.archive), args.executor, profile)
                    print(task, row["baseline"], row["selected"], flush=True)
                else:
                    _, result = improve(root, args.archive, args.executor, timeout)
                    blocked |= not delivered(result)
        except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as exc:
            print(task, str(exc)[:400], file=sys.stderr)
            blocked = True
    return int(blocked)


if __name__ == "__main__":
    sys.exit(main())
