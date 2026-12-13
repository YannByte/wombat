"""Run with python3 -I -B tests/integration/workbuddy_judge_test.py."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "benchmarks/workbuddy"))
import container as driver


class RuleJudgeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "score.json").write_text('{"status":"ok"}')
        (self.root / "reward.json").write_text('{"reward":0}')
        self.xml = self.root / "results.xml"

    def evaluate(self, code=0):
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], code)) as run:
            result = driver.run_rules([["bash", "-c", "fixture"]], self.root, self.root, {})
            self.assertGreater(run.call_args.kwargs["timeout"], 0)
            return result

    def test_code_distinguishes_measured_zero_from_infrastructure_failure(self):
        import offline
        templates = {"prepare_command": lambda: "true", "_script_verifier_command": lambda: "true"}
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 0)):
            for status in ["no_pass", "build_error", "judge_error"]:
                (self.root / "reward.json").write_text(json.dumps({"overall": 0, "test_status": status}))
                def grade():
                    return offline.code_grade({"family": "script_verifier"}, templates, str, "", self.root,
                                              self.root, {"TMPDIR": str(self.root)})
                if status == "no_pass":
                    self.assertEqual(grade(), {"score": 0})
                else:
                    with self.assertRaisesRegex(ValueError, "^judge$"):
                        grade()

    def test_injected_missing_dependency_is_unscored(self):
        import offline
        (self.root / "test_output.txt").write_text("ModuleNotFoundError: missing")
        (self.root / "reward.json").write_text('{"overall":0}')
        (self.root / "score.json").write_text('{"test_status":"no_pass","overall":0,"tests_total":1}')
        with patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 0)):
            with self.assertRaisesRegex(ValueError, "^dependencies$"):
                offline.code_grade({"family": "pytest_injected", "run": {"command": "fixture"}},
                                   {"prepare_command": lambda: "true", "_pytest_injected_command": str},
                                   str, "", self.root, self.root, {"TMPDIR": str(self.root)})

    def test_allow_only_unchanged_local_input_links(self):
        with patch.object(driver, "ROOT", self.root):
            alias = self.root / "alias"
            alias.symlink_to("reward.json")
            with self.assertRaisesRegex(ValueError, "^link$"):
                driver.snapshot()
            links = driver.source_links()
            self.assertNotIn("alias", driver.snapshot(links))
            alias.unlink()
            with self.assertRaisesRegex(ValueError, "^link$"):
                driver.snapshot(links)
            alias.symlink_to("score.json")
            with self.assertRaisesRegex(ValueError, "^link$"):
                driver.snapshot(links)
            alias.unlink()
            alias.symlink_to("..")
            with self.assertRaisesRegex(ValueError, "^link$"):
                driver.source_links()
            alias.unlink()
            alias.symlink_to(self.root / "reward.json")
            with self.assertRaisesRegex(ValueError, "^link$"):
                driver.source_links()

    def test_injected_scorer_comes_only_from_the_task_environment(self):
        import offline
        task = self.root / "task"
        (task / "environment").mkdir(parents=True)
        (self.root / "tests").mkdir()
        (self.root / "tests/gold.patch").touch()
        (self.root / "workspace").mkdir()
        other = self.root / "workspace/scorer.py"
        other.write_text("submission")
        source = task / "environment/scorer.py"
        source.symlink_to(other)
        with self.assertRaisesRegex(ValueError, "^dependencies$"):
            offline.stage_scorer(task, self.root)
        source.unlink()
        source.write_text("verified")
        offline.stage_scorer(task, self.root)
        self.assertEqual((self.root / "environment/scorer.py").read_text(), "verified")

    def test_office_views_include_runs_and_speaker_notes_without_changing_files(self):
        import io
        import zipfile
        import base64
        raw = io.BytesIO()
        with zipfile.ZipFile(raw, "w") as archive:
            for name, text in [("slides/slide1", "Main"), ("notesSlides/notesSlide1", "Notes")]:
                archive.writestr("ppt/" + name + ".xml", '<a:p xmlns:a="urn:drawing"><a:t>' + text +
                                 '</a:t><a:t> text</a:t></a:p>')
        files = {"deck.pptx": base64.b64encode(raw.getvalue()).decode(), "bad.docx": "eA=="}
        views = driver.evidence({}, files)["views"]
        self.assertIn("Main text", views["deck.pptx"])
        self.assertIn("Notes text", views["deck.pptx"])
        self.assertNotIn("bad.docx", views)
        self.assertEqual(base64.b64decode(files["deck.pptx"]), raw.getvalue())

    def test_real_zero(self):
        self.xml.write_text('<testsuite><testcase name="rule"><failure/></testcase></testsuite>')
        self.assertEqual(self.evaluate(), {"score": 0})

    def test_launch_failure_cannot_score_zero(self):
        for body in [None, "<broken", "<testsuite/>", "<testsuite><testcase><error/></testcase></testsuite>",
                     '<testsuite><testcase name="pytest_results_missing"/></testsuite>']:
            with self.subTest(body=body):
                if body is not None:
                    self.xml.write_text(body)
                with self.assertRaisesRegex(ValueError, "^judge$"):
                    self.evaluate()

    def test_script_failure_and_evidence_rejection(self):
        with self.assertRaisesRegex(ValueError, "^judge$"):
            self.evaluate(2)
        manifest = self.root / "evaluator_artifact_manifest.json"
        manifest.write_text(json.dumps({"status": "needs_review"}))
        for code in [0, 1]:
            with self.assertRaisesRegex(ValueError, "^evidence rejected$"):
                self.evaluate(code)

    def test_timeout_is_reported(self):
        with patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired([], 120)):
            with self.assertRaisesRegex(ValueError, "^timeout$"):
                driver.run_rules([["bash"]], self.root, self.root, {})


if __name__ == "__main__":
    unittest.main()
