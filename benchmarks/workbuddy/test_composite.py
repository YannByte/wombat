"""Offline checks. The pinned Office integration uses a loopback-only model stub."""
import asyncio
import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from composite import PREFIX, combined_score, judge_inputs, judge_profile, office_config, run_judge
from office import DATASET, TASKS, digest
from p0 import bind_judge

ARCHIVE = Path.home()/".cache/wombat/workbuddy"/(DATASET+".tar.gz")


def gateway(url):
    return {"WOMBAT_BENCH_JUDGE": "gateway", PREFIX+"BASE_URL": url,
            PREFIX+"MODEL": "stub", PREFIX+"API_KEY": "synthetic-secret"}


class JudgeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    def test_profile_is_private_and_frozen(self):
        with patch.dict(os.environ, {}, clear=True), patch("composite.native_agent", return_value=Path(__file__)):
            self.assertEqual(judge_profile()["provider"], "codex")
            os.environ["WOMBAT_BENCH_JUDGE"] = "gateway"
            with self.assertRaises(ValueError):
                judge_profile()
            os.environ.update(gateway("http://untrusted.example"))
            with self.assertRaises(ValueError):
                judge_profile()
            os.environ.update(gateway("https://example.invalid/v1"))
            with patch("p0.framework"):
                self.assertEqual(bind_judge(self.root), bind_judge(self.root))
                data = (self.root/"judge-profile.json").read_text()
                self.assertNotIn("synthetic-secret", data)
                self.assertNotIn("example.invalid", data)
                os.environ[PREFIX+"MODEL"] = "different"
                with self.assertRaisesRegex(ValueError, "Judge changed"):
                    bind_judge(self.root)

    def test_worker_diagnostics_preserve_only_error_categories(self):
        from composite import worker_usage, JudgeFailure
        from llm_worker import category, diagnostic
        from p0 import measured
        async def stderr_only():
            stream = asyncio.StreamReader()
            stream.feed_data(b"x"*32768 + b"401 Unauthorized synthetic-secret")
            stream.feed_eof()
            return await diagnostic(stream)
        self.assertEqual(asyncio.run(stderr_only()), "AUTH")
        usage = dict(errors={category("proxy connection failed synthetic-secret"): 1}, calls=1, tokens=None)
        (self.root/"worker-status.json").write_text(json.dumps(usage))
        with self.assertRaisesRegex(JudgeFailure, "NETWORK"):
            with measured(self.root, "judge"):
                worker_usage(self.root, 1)
        saved = (self.root/"costs.json").read_text()
        self.assertNotIn("synthetic-secret", saved)
        self.assertEqual(json.loads(saved)[0]["errors"], {"NETWORK":1})
        self.assertIsNone(json.loads(saved)[0]["tokens"])

    def test_rejects_bad_evidence(self):
        for filename in ("score.json", "reward.json"):
            (self.root/filename).write_text("{}")
        text = self.root/"artifact_text"
        text.mkdir()
        (text/"item").write_text("changed")
        (text/"link").symlink_to(self.root/"score.json")
        for name in ("../score.json", "link", "item"):
            record = dict(text_path="artifact_text/"+name, sha256=digest(b"{}"), extract_status="ok")
            (self.root/"artifact_manifest.json").write_text(json.dumps(dict(artifacts=[record])))
            with self.assertRaises(ValueError):
                judge_inputs(self.root)

    @unittest.skipUnless(ARCHIVE.exists() and os.environ.get("WOMBAT_WORKBUDDY_HOME"),
                         "requires the pinned Office bundle and local WorkBuddy checkout")
    def test_original_office_rubrics_and_merge(self):
        prompts = []
        class Stub(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                prompt = body["messages"][-1]["content"]
                rid = prompt.rsplit("## Rubric\nID: ", 1)[1].splitlines()[0]
                prompts.append(prompt)
                passed = int(rid == first_id)
                answer = dict(id=rid, verdict="pass" if passed else "fail", score=passed, reason="stub")
                data = json.dumps(dict(choices=[dict(message=dict(content=json.dumps(answer)))])).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(data)

        server = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        env = gateway(f"http://127.0.0.1:{server.server_port}/v1")
        env["NO_PROXY"] = "localhost,127.0.0.1"
        with patch.dict(os.environ, env):
            for task, count, weight in zip(TASKS, (14, 11, 6), (0.3, 0.3, 0.2), strict=True):
                logs = self.root/task
                logs.mkdir()
                config, _ = office_config(ARCHIVE, task)
                first_id = config["llm_judge"]["rubrics"][0]["id"]
                entries = []
                for a in config["artifacts"]:
                    name = "artifact_text/"+a["id"]+".md"
                    path = logs/name
                    path.parent.mkdir(exist_ok=True)
                    path.write_bytes(b"sample evidence")
                    entries.append(dict(a, text_path=name, extract_status="ok", sha256=digest(path.read_bytes())))
                (logs/"artifact_manifest.json").write_text(json.dumps(dict(artifacts=entries)))
                for filename in ("score.json", "reward.json"):
                    (logs/filename).write_text('{"reward":0.5,"test_pass_rate":0.5}')
                prompts.clear()
                result = run_judge(ARCHIVE, task, logs, judge_profile())
                self.assertEqual(len(prompts), count)
                self.assertTrue(all("sample evidence" in prompt for prompt in prompts))
                self.assertFalse((logs/"llm_judge.json").exists())
                merged = combined_score(ARCHIVE, task, 0.5, result)
                self.assertEqual(merged["llm_weight"], weight)
                self.assertEqual(merged["rubricErrors"], 0)
                self.assertEqual(merged["rubricsPassed"], 1)
                self.assertEqual(merged["overall"], round(0.5*(1-weight)+weight*round(1/count, 4), 4))
                result["rubrics"][-1]["error_type"] = "format_error"
                self.assertEqual(combined_score(ARCHIVE, task, 0.5, result)["rubricErrors"], 1)
                from composite import JudgeFailure
                with self.assertRaisesRegex(JudgeFailure, "NETWORK"):
                    combined_score(ARCHIVE, task, 0.5, dict(result, usage=dict(errors={"NETWORK":1}),
                        rubrics=[dict(r, verdict="fail", score=0, error_type="api_error") for r in result["rubrics"]]))
                result["score_merge"]["llm_weight"] = 0
                with self.assertRaisesRegex(ValueError, "weight"):
                    combined_score(ARCHIVE, task, 0.5, result)
