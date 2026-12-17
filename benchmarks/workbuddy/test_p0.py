import json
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
        (self.root / "results.xml").write_text("<testsuite><testcase/></testsuite>")
        (self.root / "score.json").write_text('{"test_pass_rate": 0}')
        (self.root / "reward.json").write_text('{"reward":0}')
        self.assertEqual(score_from(self.root), 0)
        (self.root / "results.xml").write_text('<testsuite><testcase name="pytest_results_missing"/></testsuite>')
        with self.assertRaises(ValueError):
            score_from(self.root)

    def test_missing_rows(self):
        with patch("builtins.print"):
            self.assertEqual(report(self.root), 1)
        self.assertIsNone(json.loads((self.root / "report.json").read_text())["meanDeltaPoints"])

    @patch("p0.call", return_value={"selection": {"seal": "other"}})
    @patch("p0.improve", return_value=({"baseline":{}}, {"status":"stopped","selection":{"seal":"selected"}}))
    def test_no_unsealed_scoring(self, *_):
        with self.assertRaises(ValueError):
            freeze(self.root, None)

    def test_freeze_only_queries_selection_and_matching_trial(self):
        base = dict(runId="original", trialId="initial")
        ref = dict(runId="chosen", evaluationId="evaluation", trialId="composition")
        files = [dict(path="out", sha256="selected")]
        selection = dict(selected=ref, pool=[ref], artifacts=files)
        before = dict(baseline=base)
        result = dict(selection=selection, source=before, status="stopped", reason="DELIVERY_SELECTED")
        calls = [dict(role=role, status="accepted", model=IMPROVER, effort="high", speed="fast")
                 for role in ("proposer", "proposer", "composer")]
        journal = dict(selection=selection, baseline=base, completedSteps=1, method="harness2",
                       batches=[dict(calls=calls)])
        plan = dict(probeOnly=True, evaluationId="evaluation", parentRun=dict(kind="exploration", id="original"))
        trial = dict(trialId="composition", artifacts=files)
        run = dict(probe=dict(reference=ref), trials=[trial], status="completed")
        with patch("p0.improve", return_value=(before, result)), patch("p0.call") as query:
            query.side_effect = [journal, dict(plan=plan, run=run)] * 2
            self.assertEqual(freeze(self.root, None), (result, before, run))
            self.assertEqual([c.kwargs["action"] for c in query.call_args_list],
                             ["exploration_status", "evaluation_status"])
            trial["artifacts"] = [dict(path="out", sha256="other")]
            with self.assertRaisesRegex(ValueError, "differs"):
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
            return ref, dict(runId=name, trials=[dict(trialId=name, status="completed", actual=actual, artifacts=[artifact])])
        base, before = trial("initial", b"old")
        selected, after = trial("composition", b"chosen")
        result = dict(explorationId="pilot", source=dict(baseline=base),
                      selection=dict(seal="stable", selected=selected), runState=dict(usage=dict(sessions=7)))
        def score(archive, task, work, expected, dest):
            value = {b"old": 0.4, b"chosen": 0.8}[(work/"out").read_bytes()]
            logs = dest / "verifier"
            logs.mkdir()
            (logs / "score.json").write_text(json.dumps(dict(reward=value)))
            (logs / "results.xml").write_text("<testsuite><testcase/></testsuite>")
            return value
        grade.side_effect = score
        first = compare(root, None, (result, before, after))
        self.assertEqual(first["deltaPoints"], 40)
        self.assertEqual(compare(root, None, (result, before, after)), first)
        self.assertEqual(grade.call_count, 2)
        (data / "composition").write_bytes(b"edited")
        with self.assertRaisesRegex(ValueError, "changed"):
            compare(root, None, (result, before, after))
