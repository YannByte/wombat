"""One isolated Codex session or one offline Office rule evaluation per container."""
import re
import base64
import hashlib
import io
import zipfile
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import xml.etree.ElementTree as ET

ROOT = Path("/workspace")
HARNESS = ROOT / "AGENTS.md"
LIMIT = 16 * 1024 * 1024


def require(ok, code):
    if not ok:
        raise ValueError(code)


def workspace(archive="/input.tar.gz"):
    with tarfile.open(archive) as source:
        source.extractall(ROOT, filter="data")
    (ROOT / "output").mkdir(exist_ok=True)
    require(not HARNESS.is_symlink() and not HARNESS.exists() and not (ROOT / ".git").exists(), "workspace")
    for args in [["init", "-q", "-b", "main"], ["add", "-A"],
                 ["-c", "user.name=Office", "-c", "user.email=office@localhost",
                  "commit", "-q", "--allow-empty", "-m", "initial setup"]]:
        subprocess.run(["git", *args], check=True, stdout=subprocess.DEVNULL)


def source_links():
    """Pin only relative links with real, in-tree targets from the original Code archive."""
    root = ROOT.resolve(strict=True)
    links = {}
    for file in ROOT.rglob("*"):
        name = file.relative_to(ROOT)
        if name.parts[0] == ".git" or not file.is_symlink():
            continue
        try:
            target = file.resolve(strict=True)
        except (OSError, RuntimeError) as error:
            raise ValueError("link") from error
        value = file.readlink()
        require(not value.is_absolute() and target.is_relative_to(root) and target != root and
                target.relative_to(root).parts[0] not in (".git", "AGENTS.md"), "link")
        links[str(name)] = str(value)
    return links


def snapshot(links=None, *, code=False):
    if links:
        require(source_links() == links, "link")
    files = {}
    size = 0
    for file in sorted(ROOT.rglob("*")):
        name = file.relative_to(ROOT)
        if name.parts[0] in (".git", "AGENTS.md"):
            continue
        if file.is_symlink():
            require(links and str(name) in links, "link")
            continue
        if file.is_dir():
            continue
        size += file.stat().st_size
        # The driver response and the engine evidence each have a 96 MiB limit after encoding.
        require(file.is_file() and size <= (4 * LIMIT if code else LIMIT)
                and len(files) < (8192 if code else 2048), "size")
        files[str(name)] = base64.b64encode(file.read_bytes()).decode("ascii")
    return files


def run_rules(commands, logs, cwd, env):
    # A broken verifier must never turn into a scored zero on either runtime.
    def record(name):
        value = json.loads((logs / name).read_text())
        require(isinstance(value, dict), "judge")
        return value

    try:
        for command in commands:
            result = subprocess.run(command, env=env, cwd=cwd, timeout=120, stdout=subprocess.DEVNULL)
            if (logs / "evaluator_artifact_manifest.json").is_file():
                require(record("evaluator_artifact_manifest.json").get("status") != "needs_review", "evidence rejected")
            require(result.returncode == 0, "judge")
        xml = ET.parse(logs / "results.xml")
        require(xml.find(".//testcase") is not None and xml.find(".//error") is None
                and xml.find(".//testcase[@name='pytest_results_missing']") is None, "judge")
        score, reward = record("score.json"), record("reward.json")
    except subprocess.TimeoutExpired as error:
        raise ValueError("timeout") from error
    except (OSError, ET.ParseError, json.JSONDecodeError, UnicodeError) as error:
        raise ValueError("judge") from error
    require(score.get("test_status", score.get("status")) not in ("judge_error", "build_error"), "judge")
    value = reward.get("overall", reward.get("reward", reward.get("test_pass_rate")))
    require(type(value) in (int, float) and 0 <= value <= 1, "score")
    return {"score": value}


def judge(files):
    # Only the network-disabled judge sees the upstream verifier and tests.
    sys.path.insert(0, "/shared")
    from verifier.manifest import load_manifest
    from verifier.rule import prepare_command, _rule_command
    workspace()
    for child in ROOT.iterdir():
        if child.name != ".git":
            shutil.rmtree(child) if child.is_dir() else child.unlink()
    (ROOT / "output").mkdir()
    for name, data in files.items():
        relative = Path(name)
        require(not relative.is_absolute() and ".." not in relative.parts and
                relative.parts[0] not in (".git", "AGENTS.md"), "path")
        file = ROOT / relative
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(base64.b64decode(data, validate=True))
    manifest = load_manifest(Path("/"))
    commands = [["bash", "-c", script] for script in (prepare_command(), _rule_command(manifest.command))]
    return run_rules(commands, Path("/logs/verifier"), manifest.cwd, {**os.environ, **manifest.env})


def session(req, proc, local=None):
    total = 0
    sequence = 0

    def send(method, params, request=True):
        nonlocal sequence
        sequence += 1
        msg = {"jsonrpc": "2.0", "method": method, "params": params}
        if request:
            msg["id"] = sequence
        proc.stdin.write((json.dumps(msg) + "\n").encode())
        proc.stdin.flush()

    def receive():
        nonlocal total
        line = proc.stdout.readline(8 * 1024 * 1024 + 1)
        total += len(line)
        require(line and total <= 8 * 1024 * 1024, "protocol")
        msg = json.loads(line)
        require("error" not in msg and not ("method" in msg and "id" in msg), "protocol")
        if msg.get("method") in ("item/started", "item/completed"):
            require(msg["params"]["item"]["type"] not in ("mcpToolCall", "webSearch", "collabAgentToolCall"), "isolation")
        if req["action"] == "advise" and msg.get("method") in ("item/started", "item/completed"):
            kind = msg["params"]["item"]["type"]
            require(kind in ("agentMessage", "reasoning", "userMessage", "plan") or
                    (kind == "commandExecution" and req.get("evidence")), "tool")
        require(msg.get("method") != "model/rerouted", "mismatch")
        return msg

    def call(method, params):
        send(method, params)
        while True:
            msg = receive()
            if msg.get("id") == sequence:
                return msg["result"]

    call("initialize", {"clientInfo": {"name": "wombat", "version": "1"},
                        "capabilities": {"experimentalApi": True}})
    send("initialized", {}, False)
    if local:
        tools = call("mcpServerStatus/list", {"limit": 100})
        # Codex lists configured but disabled servers with no runtime or capabilities.
        require(not tools.get("nextCursor") and all(
            server["name"] in local["disabled"] and server["runtimeStatus"] is None and
            not server["tools"] and not server["resources"] and not server["resourceTemplates"]
            for server in tools["data"]), "isolation")
    model, effort = req["profile"]["model"], req["profile"]["effort"]
    cursor = None
    while True:
        page = call("model/list", {"cursor": cursor, "limit": 100})
        options = next((m for m in page["data"] if m["model"] == model), None)
        cursor = page.get("nextCursor")
        if options or not cursor:
            break
    require(options and any(o["reasoningEffort"] == effort for o in options["supportedReasoningEfforts"]), "unsupported")
    writable = req["action"] == "execute"
    params = {
        "cwd": str(ROOT), "ephemeral": True, "model": model, "approvalPolicy": "never",
        "sandbox": "workspace-write" if writable else "read-only",
        "config": {"model_reasoning_effort": effort, "web_search": "disabled",
                   "sandbox_workspace_write.network_access": False},
    }
    if local:
        params.pop("sandbox")
        params["permissions"] = local["profile"]
    tier = req["profile"].get("serviceTier")
    if tier is not None:
        require(tier == "priority", "unsupported")
        params["serviceTier"] = tier
    start = call("thread/start", params)
    observed = {"model": start.get("model"), "effort": start.get("reasoningEffort"),
                "source": "codex.thread/start", "serviceTier": start.get("serviceTier")}
    if (observed["model"] != model or observed["effort"] != effort
            or (tier is not None and observed["serviceTier"] != tier)):
        return {"observed": observed}
    require(start["thread"]["ephemeral"] and start["approvalPolicy"] == "never"
            and start["sandbox"]["type"] == ("workspaceWrite" if writable else "readOnly")
            and start["sandbox"]["networkAccess"] is False, "isolation")
    sources = local["sources"] if local else []
    if local:
        require((start.get("activePermissionProfile") or {}).get("id") == local["profile"], "isolation")
    require(start.get("instructionSources") == sources + ([str(HARNESS)] if req.get("harness") else []), "loading")
    if req["action"] == "probe":
        return {"observed": observed}
    thread = start["thread"]["id"]
    send("turn/start", {"threadId": thread, "model": model, "effort": effort,
                        "input": [{"type": "text", "text": req["prompt"], "text_elements": []}]})
    answer, tokens = "", None
    events, commands, active, timeline = [], [], set(), []
    complete = True
    while True:
        msg = receive()
        params = msg.get("params", {})
        if params.get("threadId") != thread:
            continue
        method = msg.get("method")
        if method == "thread/tokenUsage/updated":
            tokens = params["tokenUsage"]["total"]["totalTokens"]
        if writable and method in ("item/started", "item/completed"):
            item = params["item"]
            kind, identity = item.get("type"), item.get("id")
            if kind in ("agentMessage", "fileChange", "plan"):
                timeline.append(dict(method=method, item=item))
            if kind == "commandExecution":
                timeline.append(dict(method=method, itemId=identity, command=item.get("command"),
                                     status=item.get("status"), exitCode=item.get("exitCode")))
            if kind in ("commandExecution", "fileChange") and isinstance(identity, str) and 0 < len(identity) <= 128:
                done = method == "item/completed"
                event = dict(itemId=identity, phase="finished" if done else "started",
                             kind="command" if kind == "commandExecution" else "fileChange")
                if done:
                    complete &= identity in active
                    active.discard(identity)
                else:
                    active.add(identity)
                if kind == "commandExecution":
                    command = item.get("command") or ""
                    complete &= bool(command)
                    event["commandSha256"] = hashlib.sha256(command.encode()).hexdigest()
                    if done:
                        commands.append(dict(itemId=identity, command=command, output=item.get("aggregatedOutput") or ""))
                        if type(item.get("exitCode")) is int:
                            event["exitCode"] = item["exitCode"]
                        else:
                            complete = False
                        if type(item.get("durationMs")) is int and item["durationMs"] >= 0:
                            event["durationMs"] = item["durationMs"]
                events.append(event)
            elif kind not in ("agentMessage", "userMessage", "reasoning", "plan"):
                complete = False
        if method == "item/completed" and params["item"]["type"] == "agentMessage":
            answer = params["item"]["text"]
        if method == "turn/completed":
            require(params["turn"]["status"] == "completed", "execution")
            break
    result = {"observed": observed, "tokens": tokens, "text": answer}
    if writable:
        result.update(threadId=thread, turnId=params["turn"]["id"], events=events, commands=commands, timeline=timeline,
                      traceComplete=bool(complete and not active))
    return result


def main(req, local=None):
    if req["action"] == "judge":
        Path.home().mkdir(parents=True, exist_ok=True)
        return judge(req["files"])
    if not local and req["action"] == "probe":
        from workbuddy_bench.judge import JudgeSpec
        require(sys.version_info >= (3, 12) and shutil.which("git"), "dependencies")
    # A dedicated internal gateway owns authentication. Never mount an operator's home.
    if local:
        return solve(req, local)
    home = Path(os.environ["CODEX_HOME"])
    home.mkdir(parents=True, exist_ok=True)
    with (home / "config.toml").open("x") as config:
        config.write('''model_provider = "office"
[model_providers.office]
name = "Office"
base_url = "http://gateway:8080/v1"
wire_api = "responses"
''')
    return solve(req)


def workbook_text(raw):
    # Optional searchable cells for exact citations. The original workbook is always available.
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            require(sum(i.file_size for i in archive.infolist()) <= 32 * 1024 * 1024, "size")
        from openpyxl import load_workbook
        book = load_workbook(io.BytesIO(raw), read_only=True, keep_links=False)
        try:
            lines = []
            for sheet in book.worksheets:
                # Generated XLSX often omits dimensions or declares an incomplete used range.
                sheet.reset_dimensions()
                sheet.calculate_dimension(force=True)
                if not sheet.max_row or not sheet.max_column or sheet.max_row * sheet.max_column > 500000:
                    return None
                lines.append(f"Sheet {sheet.title}")
                for row in sheet.iter_rows():
                    lines.extend(f"{c.coordinate}={c.value}" for c in row if c.value is not None)
            return "\n".join(lines)
        finally:
            book.close()
    except Exception:
        return None


def office_text(raw):
    # Deliverable text for citation, including speaker notes. No macros or remote references.
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            require(sum(i.file_size for i in archive.infolist()) <= 32 * 1024 * 1024, "size")
            sections = []
            for name in sorted(archive.namelist()):
                if not re.fullmatch(r"(ppt/(slides/slide|notesSlides/notesSlide)\d+|word/document)\.xml", name):
                    continue
                xml = archive.read(name)
                require(b"<!DOCTYPE" not in xml and b"<!ENTITY" not in xml, "invalid")
                root = ET.fromstring(xml)
                lines = ["".join(t.text or "" for t in p.iter() if t.tag.endswith("}t"))
                         for p in root.iter() if p.tag.endswith("}p")]
                if any(lines):
                    sections.extend([name, *filter(None, lines)])
            return "\n".join(sections) or None
    except (OSError, ValueError, KeyError, ET.ParseError, zipfile.BadZipFile, RuntimeError):
        return None


def evidence(before, files):
    changed = sorted(name for name in before.keys() | files.keys() if before.get(name) != files.get(name))
    previous = {name: before[name] for name in changed if name in before}
    views = {}
    for name in changed:
        if name in files and name.lower().endswith((".xlsx", ".docx", ".pptx")):
            extract = workbook_text if name.lower().endswith(".xlsx") else office_text
            text = extract(base64.b64decode(files[name]))
            if text:
                views[name] = text
    manifest = json.dumps(changed, ensure_ascii=False)
    if len(manifest.encode()) > 12000:
        manifest = f"{len(changed)} changed paths. See evidence/trial-index.json."
    return dict(text="Changed paths: " + manifest, previous=previous, views=views,
                originals={name: hashlib.sha256(base64.b64decode(value)).hexdigest() for name, value in before.items()})


def mount_evidence(req):
    if not req.get("evidence"):
        return
    require(req["action"] == "advise", "isolation")
    directory = ROOT / "evidence"
    directory.mkdir(mode=0o700)
    for name, data in req["evidence"].items():
        require(re.fullmatch(r"[a-zA-Z0-9]+-[a-zA-Z0-9]+\.[a-zA-Z0-9]+(?:\.txt)?", name), "path")
        target = directory / name
        with target.open("xb") as f:
            f.write(base64.b64decode(data, validate=True))
        target.chmod(0o400)


def solve(req, local=None):
    mount_evidence(req)
    if req["action"] == "execute":
        workspace(local["archive"] if local else "/input.tar.gz")
        code = bool(local and Path(local["archive"]).parents[3].name == "wb-bench-code-v1.0")
        links = source_links() if code else {}
        before = snapshot(links, code=code)
        if req["harness"]:
            HARNESS.write_text(req["harness"], encoding="utf-8")
    version = subprocess.check_output(["codex", "--version"], text=True).strip()
    with subprocess.Popen(local["cmd"] if local else ["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        try:
            result = session(req, proc, local)
        finally:
            proc.kill()
    result["version"] = version
    if req["action"] == "execute" and "text" in result:
        require(not HARNESS.is_symlink() and ((HARNESS.read_text() if HARNESS.exists() else "") == req["harness"]), "loading")
        files = snapshot(links, code=code)
        result["answer"] = result["text"]
        result.update(evidence(before, files))
        result["loaded"] = hashlib.sha256(req["harness"].encode()).hexdigest() if req["harness"] else "absent"
        result["files"] = files
    return result


def failure(err):
    allowed = ("loading", "mismatch", "unsupported", "isolation", "protocol", "execution", "tool",
               "judge", "evidence rejected", "timeout", "size", "link", "path", "workspace", "dependencies", "score", "platform")
    return {"error": str(err) if str(err) in allowed else "invalid"}


if __name__ == "__main__":
    try:
        print(json.dumps(main(json.load(sys.stdin)), allow_nan=False, ensure_ascii=False))
    except ValueError as err:
        print(json.dumps(failure(err)))
