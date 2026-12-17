"""P0 runner. Use only public Wombat requests. Never grant an approval."""
import argparse
import fcntl
import json
import os
import subprocess
import sys
from pathlib import Path

from office import DATASET, SHA256, TASKS, digest, install, public_task, snapshot
from judge import run_rule, score_from

EXECUTOR = "gpt-6.1-terra"
IMPROVER = "gpt-6.3-astra"
REPO = Path(__file__).resolve().parents[2]


def save(file, value):
    tmp = file.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(file)


def call(root, name, **params):
    path = root / (name + ".json")
    request = json.dumps({"method": "harness", "params": params}, sort_keys=True).encode()
    key = digest(request)
    if path.exists():
        record = json.loads(path.read_bytes())
        if record["request"] != key:
            raise ValueError("Request changed. Use a new run directory.")
        return record["response"]
    env = {**os.environ, "WOMBAT_DATA_HOME": str(root.parent / "data")}
    process = subprocess.run(["wombat", "system", "call", "--json"], input=request,
                             stdout=subprocess.PIPE, env=env, timeout=2000, cwd=root / "project")
    result = json.loads(process.stdout)
    if process.returncode:
        raise RuntimeError(result.get("error"))
    if result.get("kind") == "approval":
        token = result["next"]["continueToken"]
        print(root.name, name, "waiting", token, flush=True)
        raise Pending(token)
    if name == "exploration" and result["status"] != "stopped":
        raise RuntimeError(f'Exploration {result["explorationId"]}: {result["status"]}')
    save(path, {"request": key, "response": result})
    return result


class Pending(Exception):
    pass


def improve(root, archive):
    prompt, files, output, rubric = public_task(archive, root.name)
    project = root / "project"
    install(project, files)
    item = call(root, "case", action="case_save", project=str(project), target="AGENTS.md",
                title=root.name, prompt=prompt, files=sorted(files), inputMode="frozen_fixture",
                criteria=[dict(kind="artifact", id="deliver", purpose="preserve", path=output),
                          dict(kind="content", id="quality", purpose="improve", path=output, rubric=rubric)])["item"]
    plan = call(root, "plan", action="improvement_plan", project=str(project), caseId=item["caseId"],
                revision=item["revision"], agent="codex", model=EXECUTOR, effort="medium", speed="fast",
                reviewerModel=IMPROVER, reviewerEffort="high", reviewerSpeed="fast",
                improverAgent="codex", improverModel=IMPROVER, improverEffort="high", improverSpeed="fast",
                goal=rubric, steps=1, trialTimeoutMs=180000, maxSessions=24, timeoutMs=1800000)["plan"]
    if plan["status"] != "ready":
        raise RuntimeError(plan.get("capabilityGap", plan["status"]))
    if (not plan.get("probeOnly") or plan["trialTimeoutMs"] != 180000
            or plan["agent"] != "codex" or plan["model"] != EXECUTOR
            or plan["effort"] != "medium" or plan["speed"] != "fast"
            or plan["reviewerModel"] != IMPROVER or plan["reviewerEffort"] != "high"
            or plan["reviewerSpeed"] != "fast"):
        raise ValueError("Unexpected trial conditions")
    run = call(root, "baseline", action="evaluation_run", evaluationId=plan["evaluationId"], requestId="p0")["run"]
    if run["status"] != "completed" or not run.get("baseline"):
        raise RuntimeError((run["status"], run.get("reason")))
    if run["trials"][0].get("actual") != dict(agent="codex", model=EXECUTOR, effort="medium", serviceTier="priority"):
        raise ValueError("Unconfirmed execution settings")
    result = call(root, "exploration", action="improvement_start", baseline=run["baseline"], requestId="p0")
    print(root.name, result["status"], result.get("reason"), flush=True)
    return run, result


def freeze(root, archive):
    before, result = improve(root, archive)
    baseline = before["baseline"]
    journal = call(root, "selection", action="exploration_status", baseline=baseline)
    selection = result.get("selection")
    if (result["status"] != "stopped" or not selection or journal.get("selection") != selection
            or journal["completedSteps"] != 1 or journal["method"] != "harness2"
            or journal["baseline"] != baseline or result["source"]["baseline"] != baseline):
        raise ValueError("Incomplete or inconsistent selection")
    calls = [c for batch in journal["batches"] for c in batch["calls"] if c["status"] == "accepted"]
    if (sorted(c["role"] for c in calls) != ["composer", "proposer", "proposer"]
            or any((c["model"], c["effort"], c["speed"]) != (IMPROVER, "high", "fast") for c in calls)):
        raise ValueError("Incomplete step or unexpected improvement settings")
    selected = selection.get("selected")
    if (not selected or selection["pool"] != [selected] or selected["trialId"] == baseline["trialId"]
            or result["reason"] != "DELIVERY_SELECTED"):
        raise ValueError("No sealed composition to score")
    status = call(root, "selected", action="evaluation_status",
                  evaluationId=selected["evaluationId"], runId=selected["runId"])
    plan, run = status["plan"], status["run"]
    if (not plan.get("probeOnly") or plan["evaluationId"] != selected["evaluationId"]
            or plan["parentRun"] != {"kind": "exploration", "id": baseline["runId"]}
            or run["probe"]["reference"] != selected or run["status"] != "completed"):
        raise ValueError("Wrong selected trial")
    trial, = [t for t in run["trials"] if t["trialId"] == selected["trialId"]]
    if selection["artifacts"] != trial["artifacts"]:
        raise ValueError("Delivery differs from the selected trial")
    return result, before, run


def delivery(root, run, ref, output):
    trial, = [t for t in run["trials"] if t["trialId"] == ref["trialId"]]
    if (run["runId"] != ref["runId"] or trial["status"] != "completed"
            or trial.get("actual") != dict(agent="codex", model=EXECUTOR, effort="medium", serviceTier="priority")):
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
    return content


def compare(root, archive, prepared):
    result, before, after = prepared
    selection = result["selection"]
    _, files, output, _ = public_task(archive, root.name)
    sides = {"baseline": (before, result["source"]["baseline"]), "selected": (after, selection["selected"])}
    scores, checks = {}, {}
    for side, (run, ref) in sides.items():
        content = delivery(root, run, ref, output)
        files[output] = content
        folder = root / "scores" / side
        workspace = folder / "workspace"
        install(workspace, files)
        manifest = dict(dataset=SHA256, task=root.name, seal=selection["seal"], reference=ref,
                        sha256=digest(content))
        record = folder / "submission.json"
        logs = folder / "verifier"
        if logs.exists() and (not record.exists() or json.loads(record.read_bytes()) != manifest):
            raise ValueError("Unbound score")
        save(record, manifest)
        scores[side] = score_from(logs) if logs.exists() else run_rule(
            archive, root.name, workspace, snapshot(workspace), folder)
        checks[side] = {k: v for k, v in json.loads((logs / "score.json").read_bytes()).items()
                        if k in ("tests_passed", "tests_total", "test_status")}
    row = dict(task=root.name, explorationId=result["explorationId"], seal=selection["seal"],
               references={key: ref for key, (_, ref) in sides.items()}, revision=selection.get("revision"),
               executor=EXECUTOR, improver=IMPROVER, checks=checks, **scores,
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
    parser.add_argument("--stage", choices=["improve","compare","report"], default="improve")
    args = parser.parse_args()
    os.umask(0o077)
    run = args.run.resolve()
    if run.is_relative_to(REPO):
        raise ValueError("Choose a private run directory outside the repository")
    run.mkdir(mode=0o700, parents=True, exist_ok=True)
    if args.stage == "report":
        return report(run)
    if args.stage == "compare":
        # No scores before all decisions are sealed.
        for task in TASKS:
            if not all((run/task/(step+".json")).is_file() for step in ("case","plan","baseline","exploration")):
                raise ValueError("Complete all three explorations first")
        frozen = {task: freeze(run/task, args.archive) for task in TASKS}
    blocked = False
    pending = False
    for task in [args.task] if args.task else TASKS:
        try:
            root = run/task
            root.mkdir(mode=0o700, exist_ok=True)
            with (root / "run.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if args.stage == "compare":
                    row = compare(root, args.archive, frozen[task])
                    print(task, row["baseline"], row["selected"], flush=True)
                else:
                    _, result = improve(root, args.archive)
                    blocked |= not result.get("selection") or result["status"] != "stopped"
        except Pending:
            pending = blocked = True
        except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as exc:
            print(task, str(exc)[:400], file=sys.stderr)
            blocked = True
    if pending:
        print("Review each pending scope with WOMBAT_DATA_HOME=" + str(run / "data") + " wombat system approve ID, then resume with the same command.")
    return int(blocked)


if __name__ == "__main__":
    sys.exit(main())
