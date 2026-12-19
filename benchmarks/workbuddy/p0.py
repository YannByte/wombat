"""P0 runner. Use only public Wombat requests."""
import argparse
import fcntl
import json
import os
import subprocess
import sys
from pathlib import Path

from office import DATASET, SHA256, TASKS, digest, install, public_task, snapshot
from judge import run_rule, score_from
from evidence import evidence
from environment import cli, trial_environment, bind_build

EXECUTORS = {"dsh": "deepseek-official/deepseek-flash", "codex": "gpt-6.1-terra"}
IMPROVER = "gpt-6.3-astra"
REPO = Path(__file__).resolve().parents[2]


def save(file, value):
    tmp = file.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(file)


def call(root, name, *args):
    path = root / (name + ".json")
    inputs = [digest(Path(args[i + 1]).read_bytes()) for i, arg in enumerate(args)
              if arg in ("--criteria-file", "--baseline-file")]
    command, build = cli()
    if build != json.loads((root.parent / "environment.json").read_bytes())["cli"]:
        raise ValueError("CLI build changed during the experiment")
    key = digest(json.dumps([build, args, inputs]).encode())
    if args[1] != "status" and path.exists():
        record = json.loads(path.read_bytes())
        if record["request"] != key:
            raise ValueError("Request changed. Use a new run directory.")
        return record["response"]
    env = {**os.environ, "WOMBAT_DATA_HOME": str(root.parent / "data")}
    if args[1] != "status":
        env.update(trial_environment())
    process = subprocess.run([*command, *args, "--json"], stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, env=env, timeout=2000, cwd=root / "project")
    result = json.loads(process.stdout)
    if process.returncode:
        raise RuntimeError(result.get("error"))
    if name == "exploration" and result["status"] != "stopped":
        raise RuntimeError(f'Exploration {result["explorationId"]}: {result["status"]}')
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


def improve(root, archive, agent):
    prompt, files, output, rubric = public_task(archive, root.name)
    project = root / "project"
    install(project, files)
    criteria = root / "criteria.json"
    save(criteria, [dict(kind="artifact", id="deliver", purpose="preserve", path=output),
                    dict(kind="content", id="quality", purpose="improve", path=output, rubric=rubric)])
    item = call(root, "case", "case", "create", "--target", "AGENTS.md", "--title", root.name,
                "--prompt=" + prompt, "--input-mode", "frozen_fixture", "--criteria-file", str(criteria.resolve()),
                *["--input=" + file for file in sorted(files)])["item"]
    plan = call(root, "plan", "improve", "plan", "--case-id", item["caseId"], "--revision", item["revision"],
                *execution_options(agent), "--reviewer-agent", "codex",
                "--reviewer-model", IMPROVER, "--reviewer-effort", "high", "--reviewer-speed", "fast",
                "--improver-agent", "codex", "--improver-model", IMPROVER, "--improver-effort", "high",
                "--improver-speed", "fast", "--goal=" + rubric, "--steps", "1", "--trial-timeout-ms", "180000",
                "--max-sessions", "24", "--timeout-ms", "1800000")["plan"]
    if plan["status"] != "ready":
        raise RuntimeError(plan.get("capabilityGap", plan["status"]))
    if (not plan.get("probeOnly") or plan["trialTimeoutMs"] != 180000
            or plan["agent"] != agent or plan["model"] != EXECUTORS[agent]
            or (plan.get("effort"), plan.get("speed")) != (("medium", "fast") if agent == "codex" else (None, None))
            or plan.get("reviewerAgent") != "codex"
            or plan["reviewerModel"] != IMPROVER or plan["reviewerEffort"] != "high"
            or plan["reviewerSpeed"] != "fast"):
        raise ValueError("Unexpected trial conditions")
    run = call(root, "baseline", "eval", "run", "--evaluation-id", plan["evaluationId"], "--request-id", "p0")["run"]
    if run["status"] != "completed" or not run.get("baseline"):
        raise RuntimeError((run["status"], run.get("reason")))
    verify_execution(run["trials"][0].get("actual"), agent)
    reference = root / "reference.json"
    save(reference, run["baseline"])
    result = call(root, "exploration", "improve", "start", "--baseline-file", str(reference.resolve()),
                  "--request-id", "p0")
    print(root.name, result["status"], result.get("reason"), flush=True)
    return run, result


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
    if (result["status"] != "stopped" or not selection or journal.get("selection") != selection
            or journal["completedSteps"] != 1 or journal["method"] != "harness2"
            or journal["baseline"] != baseline or result["source"]["baseline"] != baseline):
        raise ValueError("Incomplete or inconsistent selection")
    confirm_attempts(root, journal)
    selected = selection.get("selected")
    if (not selected or selection["pool"] != [selected] or selected["trialId"] == baseline["trialId"]
            or result["reason"] != "DELIVERY_SELECTED"):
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
                "inputs", "snapshotSha256", "promptSha256", "isolation", "agentVersion", "trialTimeoutMs",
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
    return {name: digest((logs / name).read_bytes()) for name in ("score.json", "results.xml", "reward.json")}


def score_checks(logs):
    return {k: v for k, v in json.loads((logs / "score.json").read_bytes()).items()
            if k in ("tests_passed", "tests_total", "test_status")}


def compare(root, archive, prepared, agent):
    result, before, after = prepared
    selection = result["selection"]
    _, files, output, _ = public_task(archive, root.name)
    sides = {"baseline": (before, result["source"]["baseline"]), "selected": (after, selection["selected"])}
    scores, checks = {}, {}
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
                        sha256=digest(content), trace=trace["detailSha256"], harness=harness)
        record = folder / "submission.json"
        logs = folder / "verifier"
        if logs.exists():
            if not record.exists() or json.loads(record.read_bytes()) != dict(manifest, scores=score_files(logs)):
                raise ValueError("Unbound score")
            scores[side] = score_from(logs)
        else:
            scores[side] = run_rule(archive, root.name, workspace, snapshot(workspace), folder, details)
            save(record, dict(manifest, scores=score_files(logs)))
        checks[side] = score_checks(logs)
    row = dict(task=root.name, explorationId=result["explorationId"], seal=selection["seal"],
               references={key: ref for key, (_, ref) in sides.items()}, revision=selection.get("revision"),
               executor=EXECUTORS[agent], executorAgent=agent, actual=trial["actual"], improver=IMPROVER, checks=checks, **scores,
               deltaPoints=round(100*(scores["selected"]-scores["baseline"]), 6),
               sessions=result["runState"]["usage"]["sessions"])
    save(root/"result.json", row)
    return row


def report(root):
    rows = []
    for task in TASKS:
        result = root / task / "result.json"
        if result.exists():
            row = json.loads(result.read_bytes())
            if row["task"] != task or "selected" not in row:
                raise ValueError("Task mismatch")
            for side in ("baseline", "selected"):
                folder = result.parent / "scores" / side
                manifest = json.loads((folder / "submission.json").read_bytes())
                if (manifest["dataset"] != SHA256 or manifest["task"] != task or manifest["seal"] != row["seal"]
                        or manifest["reference"] != row["references"][side]
                        or manifest["sha256"] != digest((folder / "workspace" / TASKS[task][0]).read_bytes())
                        or manifest["scores"] != score_files(folder / "verifier")
                        or row["checks"][side] != score_checks(folder / "verifier")
                        or row[side] != score_from(folder / "verifier")):
                    raise ValueError("Score does not match the submission")
            delta = round(100 * (row["selected"] - row["baseline"]), 6)
            if row["deltaPoints"] != delta:
                raise ValueError("Inconsistent paired score")
            rows.append(row)
    complete = len(rows) == len(TASKS)
    def mean(key):
        return round(sum(r[key] for r in rows)/len(rows), 6) if complete else None

    summary = dict(mode="local-development", dataset=DATASET, datasetSha256=SHA256, grading="rule-only",
                   meanBaseline=mean("baseline"), meanSelected=mean("selected"),
                   missing=[task for task in TASKS if task not in {r["task"] for r in rows}],
                   formalAcceptance=False, tasks=rows, total=len(TASKS), scored=len(rows),
                   paired=len(rows),
                   meanDeltaPoints=mean("deltaPoints"))
    save(root/"report.json", summary)
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if complete and summary["paired"] else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=Path)
    parser.add_argument("--archive", type=Path, default=Path.home()/".cache/wombat/workbuddy"/(DATASET+".tar.gz"))
    parser.add_argument("--task", choices=TASKS)
    parser.add_argument("--executor", choices=EXECUTORS, default="dsh")
    parser.add_argument("--stage", choices=["improve","compare","report"], default="improve")
    args = parser.parse_args()
    os.umask(0o077)
    run = args.run.resolve()
    if run.is_relative_to(REPO):
        raise ValueError("Choose a private run directory outside the repository")
    run.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (run / "environment.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        bind_build(run, args.executor)
    if args.stage == "report":
        return report(run)
    if args.stage == "compare":
        # No scores before all decisions are sealed.
        for task in TASKS:
            if not all((run/task/(step+".json")).is_file() for step in ("case","plan","baseline","exploration")):
                raise ValueError("Complete all three explorations first")
        frozen = {task: freeze(run/task, args.archive) for task in TASKS}
    blocked = False
    for task in [args.task] if args.task else TASKS:
        try:
            root = run/task
            root.mkdir(mode=0o700, exist_ok=True)
            with (root / "run.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if args.stage == "compare":
                    row = compare(root, args.archive, frozen[task], args.executor)
                    print(task, row["baseline"], row["selected"], flush=True)
                else:
                    _, result = improve(root, args.archive, args.executor)
                    blocked |= not result.get("selection") or result["status"] != "stopped"
        except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as exc:
            print(task, str(exc)[:400], file=sys.stderr)
            blocked = True
    return int(blocked)


if __name__ == "__main__":
    sys.exit(main())
