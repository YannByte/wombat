"""WorkBuddy's original Office rubric runner. Executed only after selection, in its own venv."""
import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
from collections import Counter


# Persist only allowlisted codes and counters, never prompts, replies or stderr.
failures = Counter()
tokens = []


def category(message):
    message = str(message).lower()
    for code, words in (
        ("AUTH", ("unauthorized", "401", "login", "authentication", "403")),
        ("RATE_LIMIT", ("rate limit", "429", "quota")),
        ("TIMEOUT", ("timeout", "timed out")),
        ("NETWORK", ("connection", "network", "dns", "proxy", "tls", "stream disconnected")),
        ("INVALID_REPLY", ("json", "incomplete", "oversized", "unexpected")),
    ):
        if message == code.lower() or any(word in message for word in words):
            return code
    return "REQUEST_FAILED"


async def codex_request(route, prompt, timeout):
    usage = {}
    try:
        return await request(route, prompt, timeout, usage)
    except Exception as exc:
        failures["TIMEOUT" if isinstance(exc, TimeoutError) else category(exc)] += 1
        raise
    finally:
        tokens.append(usage.get("total"))


async def diagnostic(stream):
    # Drain the pipe concurrently. Keep only a bounded tail in memory.
    tail = b""
    while chunk := await stream.read(8192):
        tail = (tail + chunk)[-16384:]
    return category(tail.decode(errors="replace"))


async def request(route, prompt, timeout, usage):
    # Each rubric gets a fresh thread. Never open the trial workspace or resume the improver.
    with tempfile.TemporaryDirectory(prefix="wb-rubric-") as cwd:
        args = [os.environ["WB_JUDGE_CODEX"], "exec", "--json", "--ephemeral", "--ignore-user-config",
                "--ignore-rules", "--skip-git-repo-check", "--no-subagents", "--sandbox", "read-only",
                "--model", route.model, "-c", 'model_reasoning_effort="high"', "-c", 'service_tier="fast"',
                "-c", 'web_search="disabled"', "-c", "project_doc_max_bytes=0"]
        for feature in ("shell_tool", "unified_exec", "apps", "plugins", "hooks", "computer_use",
                        "image_generation", "memories"):
            args.extend(["--disable", feature])
        env = {k: v for k, v in os.environ.items() if not k.startswith(("WB_JUDGE_", "WORKBUDDY_"))}
        proc = await asyncio.create_subprocess_exec(*args, "-", cwd=cwd, env=env,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            limit=256*1024)
        stderr = asyncio.create_task(diagnostic(proc.stderr))
        try:
            async with asyncio.timeout(timeout):
                proc.stdin.write(prompt.encode())
                await proc.stdin.drain()
                proc.stdin.close()
                answer, complete, size = None, False, 0
                async for line in proc.stdout:
                    size += len(line)
                    if size > 1024*1024:
                        raise ValueError("Oversized Codex judge response")
                    event = json.loads(line)
                    kind = event.get("type")
                    if kind in ("item.started", "item.completed", "item.updated"):
                        item = event["item"]
                        if item["type"] not in ("agent_message", "reasoning"):
                            raise ValueError("Unexpected Codex judge tool use")
                        if kind == "item.completed" and item["type"] == "agent_message":
                            answer = item["text"]
                    elif kind == "turn.completed":
                        complete = True
                        counts = event.get("usage") or {}
                        parts = [counts.get(k) for k in ("input_tokens", "output_tokens")]
                        if all(type(n) is int and n >= 0 for n in parts):
                            usage["total"] = sum(parts)
                    elif kind not in ("thread.started", "turn.started"):
                        raise ValueError(category(event.get("error") or event.get("message")))
                if await proc.wait():
                    raise ValueError(await stderr)
                if not complete or not answer:
                    raise ValueError("Incomplete Codex judgment")
                return answer
        finally:
            if proc.returncode is None:
                proc.kill()
                while await proc.stdout.read(8192):
                    pass
                await proc.wait()
            stderr.cancel()
            await asyncio.gather(stderr, return_exceptions=True)


async def run():
    source, task_dir, logs = map(Path, sys.argv[1:])
    sys.path.insert(0, str(source))
    from workbuddy_bench.judge import (EvaluationContext, EvidenceBundle, RegistryBuildContext,
                                      load_verifier_contract, load_verifier_registry)
    contract = load_verifier_contract(task_dir)
    registry = load_verifier_registry(RegistryBuildContext(contract=contract))
    env = {k: v for k, v in os.environ.items() if k.startswith("WORKBUDDY_VERIFIER_LLM_")}
    if "WB_JUDGE_CODEX" in os.environ:
        # The upstream plan requires a route even for its injectable request function.
        # This sentinel is never a network destination or a real credential.
        env.update(WORKBUDDY_VERIFIER_LLM_BASE_URL="https://codex.invalid",
                   WORKBUDDY_VERIFIER_LLM_API_KEY="local-callback")
    context = EvaluationContext(dataset_id=contract.dataset_id, task_id=task_dir.name, env=env,
                                host_paths={"task_dir": str(task_dir), "verifier_dir": str(logs)})
    plan = registry.plan_builder(context)
    spec, = [j for j in plan.judges if j.type == "llm_judge"]
    runner = registry.judge_runners[spec.type]
    if "WB_JUDGE_CODEX" in os.environ:
        runner.request_fn = codex_request
    result = await runner.run(context, plan, EvidenceBundle(), spec)
    if result.metadata.get("judge_status") != "completed":
        raise RuntimeError("Office rubric evaluation failed")


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except Exception as exc:
        if not failures:
            failures["IMPORT_FAILED" if isinstance(exc, ImportError) else category(exc)] += 1
        sys.exit(1)
    finally:
        total = sum(tokens) if tokens and None not in tokens else None
        (Path(sys.argv[3])/"worker-status.json").write_text(json.dumps(
            dict(errors=failures, calls=len(tokens) if tokens else None, tokens=total)))
