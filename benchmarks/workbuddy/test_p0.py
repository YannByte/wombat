import json
import os
from types import SimpleNamespace
from environment import bind_build, native_agent
from evidence import trajectory
from p0 import call, execution_options, verify_execution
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
        with patch("environment.shutil.which", return_value=str(wrapper)), patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "native"):
                native_agent()
            wrapper.write_bytes(bytes.fromhex("cffaedfe"))
            with self.assertRaisesRegex(ValueError, "credential"):
                native_agent()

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

    def test_independent_dsh_profile_and_public_tool_events(self):
        self.assertEqual(execution_options("dsh"), ["--agent", "dsh", "--model", "deepseek-official/deepseek-flash"])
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

    @patch("p0.public_task", return_value=("prompt", {}, "out", "quality"))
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

    @patch("p0.public_task", return_value=("prompt", {}, "out", "quality"))
    @patch("p0.run_rule")
    def test_score_exact_selected_output_and_resume(self, grade, _):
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
            passed = int(5*value)
            for filename in ("score.json", "reward.json"):
                (logs / filename).write_text(json.dumps(dict(reward=value, tests_total=5, tests_passed=passed)))
            (logs / "results.xml").write_text("<testsuite>" + "<testcase/>"*passed +
                                              "<testcase><failure/></testcase>"*(5-passed) + "</testsuite>")
            return value
        grade.side_effect = score
        first = compare(root, None, (result, before, after), "codex")
        self.assertEqual(first["deltaPoints"], 40)
        self.assertEqual(compare(root, None, (result, before, after), "codex"), first)
        self.assertEqual(grade.call_count, 2)
        first["deltaPoints"] = 100
        (root / "result.json").write_text(json.dumps(first))
        with patch("p0.TASKS", {root.name: ("out", "")}), self.assertRaisesRegex(ValueError, "paired score"):
            report(self.root)
        candidate = root / "scores" / "selected" / "verifier" / "results.xml"
        candidate.write_bytes(candidate.read_bytes() + b" ")
        with self.assertRaisesRegex(ValueError, "Unbound score"):
            compare(root, None, (result, before, after), "codex")
        (data / "composition").write_bytes(b"edited")
        with self.assertRaisesRegex(ValueError, "changed"):
            compare(root, None, (result, before, after), "codex")
