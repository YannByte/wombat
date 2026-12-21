import json
import p0
import os
from types import SimpleNamespace
from environment import bind_build, native_agent, dsh_route, trial_environment
from evidence import trajectory
from p0 import call, execution_options, improve, verify_execution
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from judge import score_from
from office import dataset, digest, install, snapshot
from p0 import IMPROVER, compare, freeze, report


class PilotTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    @patch("p0.public_task", return_value=("original task", {}, "out", "doc-ops"))
    def test_plan_only_supplies_the_public_category_and_a_shared_goal(self, _):
        with patch("p0.call", side_effect=[{"item": {"caseId": "id", "revision": "r"}}, {"plan": {"status": "blocked"}}]) as call:
            with self.assertRaises(RuntimeError):
                improve(self.root, None, "dsh", 300000)
        self.assertEqual([a for a in call.call_args_list[0].args if str(a).startswith("--requires=")],
                         ["--requires=python3"])
        self.assertEqual(call.call_args.kwargs["requires"], ["python3"])
        args = call.call_args.args
        self.assertEqual(args[args.index("--trial-timeout-ms") + 1], "300000")
        options = Path(args[args.index("--options-file") + 1])
        self.assertEqual(json.loads(options.read_bytes()), {"domain": "office", "category": "doc-ops"})
        self.assertIn("--goal=Improve task completion without changing the original requirements.", args)
        self.assertNotIn("doc-ops", (self.root / "criteria.json").read_text())

    @patch("p0.public_task", return_value=("original task", {"doc.PDF": b"pdf"}, "out", "doc-ops"))
    def test_only_pdf_cases_request_conversion(self, _):
        with patch("p0.call", side_effect=[{"item": {"caseId": "id", "revision": "r"}}, {"plan": {"status": "blocked"}}]) as call:
            with self.assertRaises(RuntimeError):
                improve(self.root, None, "dsh", 300000)
        self.assertIn("--requires=pdftotext", call.call_args_list[0].args)
        self.assertEqual(call.call_args.kwargs["requires"], ["python3", "pdftotext"])
        with patch("environment.native_agent", return_value="codex"), patch.dict(os.environ, {"WOMBAT_BENCH_PDFTOTEXT": "relative"}):
            self.assertEqual(list(json.loads(trial_environment(["python3"])["WOMBAT_TOOLS"])), ["python3"])
            with self.assertRaisesRegex(ValueError, "WOMBAT_BENCH_PDFTOTEXT"):
                trial_environment(["python3", "pdftotext"])

    def test_trial_budget_is_frozen_across_commands(self):
        for invalid in (0, 999, 300001):
            with self.assertRaisesRegex(ValueError, "trial-timeout-ms"):
                p0.bind_experiment(self.root, None, invalid)
        self.assertEqual(p0.bind_experiment(self.root, None, None), (list(p0.TASKS), 180000))
        with self.assertRaisesRegex(ValueError, "scope or timeout"):
            p0.bind_experiment(self.root, next(iter(p0.TASKS)), None)

    @patch("p0.bind_build")
    @patch("builtins.print")
    @patch("p0.TASKS", {"a": "out", "b": "out"})
    def test_single_task_budget_and_grading(self, *_):
        self.addCleanup(os.umask, os.umask(0o077))
        def run(*args):
            with patch("sys.argv", ["p0", "--run", str(self.root), *args]):
                return p0.main()
        success = dict(explorationId="e", status="stopped", reason="DELIVERY_SELECTED",
                       selection=dict(selected=1, pool=[1]))
        with patch("p0.improve", return_value=({}, success)) as start:
            self.assertEqual(run("--only-task", "a", "--trial-timeout-ms", "300000"), 0)
            start.assert_called_once()
            self.assertEqual(start.call_args.args[-1], 300000)
            with self.assertRaisesRegex(ValueError, "scope or timeout"):
                run("--trial-timeout-ms", "180000")
            with self.assertRaisesRegex(ValueError, "outside"):
                run("--task", "b")
        p0.save(self.root/"a"/"exploration.json", dict(response=success))
        with patch("p0.call", return_value=success) as status, patch("p0.bind_judge"), patch("p0.freeze"), \
                patch("p0.compare", return_value=dict(baseline=0, selected=1)) as score:
            self.assertEqual(run("--stage", "compare"), 0)
            status.assert_called_once()
            score.assert_called_once()
        self.assertEqual(run("--stage", "report"), 1)
        summary = json.loads((self.root/"report.json").read_bytes())
        self.assertEqual((summary["total"], summary["trialTimeoutMs"], summary["missing"]), (1,300000,["a"]))
        self.assertFalse((self.root/"b").exists())

    def test_wrong_archive_and_input_drift(self):
        file = self.root / "fake"
        file.write_bytes(b"invalid")
        with self.assertRaisesRegex(ValueError, "checksum"):
            dataset(file)
        project = self.root / "work"
        install(project, {"input/a": b"input"})
        (project / "input/a").write_bytes(b"drift")
        with self.assertRaises(ValueError):
            install(project, {"input/a": b"input"})
        (project / "link").symlink_to(file)
        with self.assertRaises(ValueError):
            snapshot(project)

    def test_judge_failure_is_not_zero(self):
        (self.root / "results.xml").write_text("<testsuite><testcase><failure/></testcase></testsuite>")
        (self.root / "score.json").write_text('{"test_pass_rate": 0, "tests_passed":0, "tests_total":1}')
        (self.root / "reward.json").write_text('{"reward":0, "tests_passed":0, "tests_total":1}')
        self.assertEqual(score_from(self.root), 0)
        (self.root / "score.json").write_text('{"test_pass_rate":1,"tests_passed":0,"tests_total":1}')
        with self.assertRaisesRegex(ValueError, "Inconsistent"):
            score_from(self.root)
        (self.root / "results.xml").write_text('<testsuite><testcase name="pytest_results_missing"/></testsuite>')
        with self.assertRaises(ValueError):
            score_from(self.root)

    def test_missing_rows(self):
        with patch("builtins.print"):
            self.assertEqual(report(self.root), 1)
        self.assertIsNone(json.loads((self.root / "report.json").read_text())["meanDeltaPoints"])

    def test_no_login_wrapper_or_unverified_credentials(self):
        wrapper = self.root / "codex"
        wrapper.write_text("#!/bin/sh")
        with patch("environment.DESKTOP_CODEX", self.root/"absent"), patch("environment.shutil.which", return_value=str(wrapper)), patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "native"):
                native_agent()
            wrapper.write_bytes(bytes.fromhex("cffaedfe"))
            with self.assertRaisesRegex(ValueError, "credential"):
                native_agent()

    def test_login_route_cannot_change_during_resume(self):
        with patch.dict(os.environ, {}, clear=True), patch("environment.cli", return_value=(["app"], "same")):
            self.assertEqual(dsh_route(), "deepseek-account")
            bind_build(self.root)
            os.environ["WOMBAT_DSH_MODEL_GATEWAY"] = "http://127.0.0.1:8888"
            self.assertEqual(dsh_route(), "deepseek-official")
            with self.assertRaisesRegex(ValueError, "changed"):
                bind_build(self.root)

    @patch.dict(os.environ, {"WORKBUDDY_VERIFIER_LLM_API_KEY": "private", "WOMBAT_BENCH_JUDGE": "gateway"})
    def test_changed_build_and_live_queries(self):
        with patch("environment.cli", return_value=(["app"], "first")):
            bind_build(self.root)
            with self.assertRaisesRegex(ValueError, "changed"):
                bind_build(self.root, "codex")
        with patch("environment.cli", return_value=(["app"], "second")):
            with self.assertRaisesRegex(ValueError, "changed"):
                bind_build(self.root)
        task = self.root / "t"
        task.mkdir()
        with patch("p0.cli", return_value=(["app"], "first")), patch("p0.subprocess.run") as run:
            run.side_effect = [SimpleNamespace(stdout=json.dumps({"revision": i}), returncode=0) for i in range(2)]
            for i in range(2):
                self.assertEqual(call(task, "live", "eval", "status")["revision"], i)
            self.assertEqual(run.call_count, 2)
            self.assertNotIn("WORKBUDDY_VERIFIER_LLM_API_KEY", run.call_args.kwargs["env"])
            self.assertNotIn("WOMBAT_BENCH_JUDGE", run.call_args.kwargs["env"])

    def test_timeout_replays_the_frozen_segment_only_once(self):
        task = self.root/"task"
        task.mkdir()
        p0.save(task/"reference.json", {})
        p0.save(self.root/"environment.json", dict(cli="build"))
        paused = dict(status="paused", reason="ROLE_TIMEOUT", segmentId="s", explorationId="e")
        done = dict(status="stopped", reason="DELIVERY_SELECTED", selection=dict(selected=1, pool=[1]))
        args = (task, "exploration", "improve", "start", "--request-id", "p0")
        with patch("p0.cli", return_value=(["app"], "build")), patch("p0.trial_environment", return_value={}), \
                patch("p0.subprocess.run") as invoke:
            invoke.side_effect = [SimpleNamespace(stdout=json.dumps(r), returncode=0)
                                  for r in (paused, dict(batches=[]), done)]
            with self.assertRaisesRegex(RuntimeError, "ROLE_TIMEOUT"):
                call(*args)
            self.assertEqual(call(*args), done)
            self.assertEqual(call(*args), done)
            self.assertEqual(invoke.call_count, 3)
            self.assertEqual(invoke.call_args.args[0][1:-1],
                ["improve", "resume", "--exploration-id", "e", "--segment-id", "s"])

    @patch("p0.bind_build")
    @patch("builtins.print")
    @patch("p0.TASKS", {"a": "out", "b": "out"})
    def test_terminal_failure_is_separate_from_pending_or_scored_work(self, *_):
        self.addCleanup(os.umask, os.umask(0o077))
        failed = dict(explorationId="old", status="stopped", reason="NO_DELIVERY", selection={"pool":[]})
        success = dict(explorationId="b", status="stopped", reason="DELIVERY_SELECTED",
                       selection=dict(selected=1, pool=[1]))
        def run(*args):
            with patch("sys.argv", ["p0", "--run", str(self.root), *args]):
                return p0.main()
        with patch("p0.improve", return_value=({}, failed)):
            self.assertEqual(run("--task", "a"), 1)
        for name, result in [("a", failed), ("b", success)]:
            (self.root/name).mkdir(exist_ok=True)
            p0.save(self.root/name/"exploration.json", dict(response=result))
        with patch("p0.call", side_effect=lambda root,*args: p0.response(root, "exploration")), \
                patch("p0.bind_judge"), patch("p0.freeze"), patch("p0.compare", return_value=dict(baseline=0, selected=1)) as score:
            self.assertEqual(run("--stage", "compare"), 1)
            self.assertEqual(score.call_count, 1)
            self.assertEqual(score.call_args.args[0], self.root/"b")
            self.assertEqual(run("--stage", "compare", "--task", "b"), 0)
            with self.assertRaisesRegex(ValueError, "NO_DELIVERY"):
                p0.new_attempt(self.root, "b", "dsh")
            retry = p0.new_attempt(self.root, "a", "dsh")
            retry.mkdir()
            p0.save(retry/"exploration.json", dict(response=dict(status="paused", reason="ROLE_TIMEOUT")))
            with self.assertRaisesRegex(ValueError, "finish all"):
                run("--stage", "compare", "--task", "b")
            self.assertEqual(score.call_count, 2)
        self.assertEqual(report(self.root), 1)
        summary = json.loads((self.root/"report.json").read_bytes())
        self.assertEqual(summary["firstPassDelivered"], 1)
        self.assertEqual(summary["missingReasons"], {"a":"ROLE_TIMEOUT", "b":"NOT_SCORED"})
        self.assertIsNone(summary["meanDeltaPoints"])
        a, retry = summary["attemptHistory"]["a"]
        self.assertEqual(a["reason"], "NO_DELIVERY")
        self.assertEqual(retry["retryOf"], "old")

    def test_independent_dsh_profile_and_public_tool_events(self):
        self.assertEqual(execution_options("dsh"), ["--agent", "dsh", "--model", dsh_route()+"/deepseek-flash"])
        self.assertIn("--speed", execution_options("codex"))
        with self.assertRaises(ValueError):
            verify_execution(dict(agent="codex", model="gpt-6.1-terra"), "dsh")
        events = [dict(type="tool/call", tool="write", arguments=dict(file_path="a"), callId="first"),
                  dict(type="tool/result", tool="write", failed=True, callId="first")]
        self.assertTrue(json.loads(trajectory(dict(timeline=events)))["failed"])
        with self.assertRaises(ValueError):
            trajectory(dict(timeline=events[:-1]))

    def test_failed_commands_and_file_changes_reach_verifier(self):
        actions = trajectory(dict(commands=[dict(itemId="c", command="false")],
            events=[dict(itemId="c", kind="command", phase="finished", exitCode=1),
                    dict(itemId="f", kind="fileChange", phase="finished")],
            timeline=[dict(method="item/completed", item=dict(type="fileChange", id="f",
                     changes=[dict(path="draft", kind=dict(type="update"))]))]))
        first, second = map(json.loads, actions.splitlines())
        self.assertEqual(first["exitCode"], 1)
        self.assertEqual(second["arguments"]["path"], "draft")

    @patch("p0.public_task", return_value=("prompt", {}, "out", "doc-ops"))
    def test_freeze_only_queries_selection_and_matching_trial(self, _):
        base = dict(runId="original", trialId="initial", evaluationId="initial-plan")
        ref = dict(runId="chosen", evaluationId="evaluation", trialId="composition")
        files = [dict(path="out", sha256="selected")]
        selection = dict(selected=ref, pool=[ref], artifacts=files)
        before = dict(baseline=base, status="completed")
        result = dict(selection=selection, source=before, status="stopped", reason="DELIVERY_SELECTED")
        calls = [dict(ownerAttemptId=str(i), agent="codex", role=role, status="accepted", model=IMPROVER, effort="high", speed="fast")
                 for i, role in enumerate(("proposer", "proposer", "composer"))]
        journal = dict(selection=selection, baseline=base, completedSteps=1, method="harness2",
                       batches=[dict(calls=calls, attempts=[
                           dict(attemptId=str(i), role="proposal" if i < 2 else "composition") for i in range(3)])])
        plan = dict(probeOnly=True, evaluationId="evaluation", parentRun=dict(kind="exploration", id="original"))
        trial = dict(trialId="composition", artifacts=files)
        run = dict(probe=dict(reference=ref), trials=[trial], status="completed")
        plan["project"] = str(self.root / "project")
        initial = dict(plan=dict(evaluationId="initial-plan", project=plan["project"]), run=before)
        (self.root / "exploration.json").write_text(json.dumps(dict(response=result)))
        (self.root / "reference.json").write_text(json.dumps(base))
        with patch("p0.call") as query:
            query.side_effect = [initial, journal, dict(plan=plan, run=run)] * 2 + [initial, {"selection": {}}]
            self.assertEqual(freeze(self.root, None), (result, before, run))
            self.assertEqual([c.args[2:4] for c in query.call_args_list],
                             [("eval", "status"), ("explore", "status"), ("eval", "status")])
            trial["artifacts"] = [dict(path="out", sha256="other")]
            with self.assertRaisesRegex(ValueError, "differs"):
                freeze(self.root, None)
            with self.assertRaisesRegex(ValueError, "inconsistent selection"):
                freeze(self.root, None)

    @patch("p0.public_task", return_value=("prompt", {}, "out", "doc-ops"))
    @patch("composite.office_config")
    @patch("p0.run_judge")
    @patch("p0.run_rule")
    def test_score_exact_selected_output_and_resume(self, grade, judge, config, _):
        profile = dict(provider="codex", model="judge")
        (self.root / "judge-profile.json").write_text(json.dumps(profile))
        weights = dict(method="weighted_sum", rule_weight=0.7, llm_weight=0.3)
        def finalize(score, ctx, plan, merge):
            overall = round(score.reward*merge["rule_weight"] + score.numeric["llm_judge"]*merge["llm_weight"], 4)
            score.metadata["score_merge"] = dict(merge, applied=True, overall=overall)
            return score
        config.return_value = (dict(score_merge=weights, llm_judge=dict(
            method="rubric_binary_mean", rubrics=[dict(id="quality")])), finalize)
        def verdict(passed):
            return dict(score_merge=weights, llm_judge=passed, llm_rubrics_passed=passed, llm_rubrics_total=1,
                        rubrics=[dict(id="quality", verdict="pass" if passed else "fail", score=passed)])
        judge.side_effect = [verdict(1), RuntimeError("interrupted"), verdict(0)]
        root = self.root / "task"
        data = self.root / "data"
        data.mkdir()
        def trial(name, content):
            path = data / name
            path.write_bytes(content)
            ref = dict(trialId=name, runId=name, evaluationId=name)
            artifact = dict(path="out", storedPath=str(path), status="new", partial=False,
                            sha256=digest(content), bytes=len(content))
            actual = dict(agent="codex", model="gpt-6.1-terra", effort="medium", serviceTier="priority")
            evidence = data / (name + ".json")
            evidence.write_bytes(b"{}")
            trace = dict(complete=True, detailPath=str(evidence), detailSha256=digest(b"{}"),
                         harness=dict(target="AGENTS.md", status="absent"))
            return ref, dict(runId=name, trials=[dict(trialId=name, trace=trace, status="completed", actual=actual, artifacts=[artifact])])
        base, before = trial("initial", b"old")
        selected, after = trial("composition", b"chosen")
        result = dict(explorationId="pilot", source=dict(baseline=base),
                      selection=dict(seal="stable", selected=selected), runState=dict(usage=dict(sessions=7)))
        def score(archive, task, work, expected, dest, details):
            value = {b"old": 0.4, b"chosen": 0.8}[(work/"out").read_bytes()]
            logs = dest / "verifier"
            logs.mkdir()
            install(logs/"artifact_text", {"out.txt": (work/"out").read_bytes()})
            item = dict(text_path="artifact_text/out.txt", extract_status="ok", sha256=digest((work/"out").read_bytes()))
            (logs/"artifact_manifest.json").write_text(json.dumps(dict(artifacts=[item])))
            passed = int(5*value)
            for filename in ("score.json", "reward.json"):
                (logs / filename).write_text(json.dumps(dict(reward=value, tests_total=5, tests_passed=passed)))
            (logs / "results.xml").write_text("<testsuite>" + "<testcase/>"*passed +
                                              "<testcase><failure/></testcase>"*(5-passed) + "</testsuite>")
            return value
        grade.side_effect = score
        with self.assertRaisesRegex(RuntimeError, "interrupted"):
            compare(root, None, (result, before, after), "codex", profile)
        self.assertFalse((root/"result.json").exists())
        first = compare(root, None, (result, before, after), "codex", profile)
        self.assertEqual(first["deltaPoints"], -2)
        self.assertEqual((first["baseline"], first["selected"]), (0.58, 0.56))
        self.assertEqual(compare(root, None, (result, before, after), "codex", profile), first)
        self.assertEqual(grade.call_count, 2)
        self.assertEqual(judge.call_count, 3)
        with patch("p0.TASKS", {root.name: "out"}), patch("builtins.print"):
            self.assertEqual(report(self.root), 0)
            summary = json.loads((self.root/"report.json").read_bytes())
            self.assertEqual(summary["meanDeltaPoints"], -2)
            self.assertEqual(summary["grading"], "rule+llm")
            costs = summary["attemptHistory"][root.name][0]["scoring"]
            self.assertEqual([r["stage"] for r in costs["selected"]], ["rules","judge","judge"])
            self.assertEqual(costs["selected"][1]["failure"], "RuntimeError")
            self.assertEqual(len(costs["baseline"]), 2)
            record = root/"scores"/"baseline"/"submission.json"
            raw = record.read_bytes()
            record.write_bytes(raw + b" ")
            with self.assertRaisesRegex(ValueError, "Submission"):
                report(self.root)
            record.write_bytes(raw)
        first["deltaPoints"] = 100
        (root / "result.json").write_text(json.dumps(first))
        with patch("p0.TASKS", {root.name: "out"}), self.assertRaisesRegex(ValueError, "paired score"):
            report(self.root)
        candidate = root / "scores" / "selected" / "verifier" / "results.xml"
        candidate.write_bytes(candidate.read_bytes() + b" ")
        with self.assertRaisesRegex(ValueError, "Unbound score"):
            compare(root, None, (result, before, after), "codex", profile)
        (data / "composition").write_bytes(b"edited")
        with self.assertRaisesRegex(ValueError, "changed"):
            compare(root, None, (result, before, after), "codex", profile)
