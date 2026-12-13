"""Local macOS development runs. The judge and the model do not share a workspace."""
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import signal
import subprocess
import sys
import tempfile
import tomllib
import re

sys.path.insert(0, str(Path(__file__).parent))
import container as driver
from offline import grade, python_paths


def codex(req):
    writable = req["action"] == "execute"
    mode = "write" if writable else "read"
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
    sources = [str(p) for p in (home / "AGENTS.override.md", home / "AGENTS.md") if p.is_file()][:1]
    env_path = f"{sys.prefix}/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    roots = python_paths()
    tools = Path(sys.prefix).parent / "pdf-tools"
    if Path(sys.prefix).name == "office-venv" and tools.is_dir():
        driver.require(tools.resolve() == tools and (tools / "bin/pdftotext").is_file(), "dependencies")
        roots.append(str(tools))
        env_path += ":" + str(tools / "bin")
    libraries = ",".join(json.dumps(p) + '="read"' for p in roots)
    config = [
        'approval_policy="never"', 'allow_login_shell=false', 'web_search="disabled"',
        'shell_environment_policy.inherit="none"',
        'shell_environment_policy.set={PATH=' + json.dumps(env_path) + '}',
        'permissions={office={network={enabled=false},filesystem={":minimal"="read",'
        '":workspace_roots"={"."="' + mode + '"},' + libraries + '}}}', 'default_permissions="office"',
        'mcp_servers={}', 'developer_instructions=""',
    ]
    # CLI tables merge with the user's settings. Disable each named server explicitly.
    settings = home / "config.toml"
    names = []
    if settings.exists():
        names = tomllib.loads(settings.read_text()).get("mcp_servers", {}).keys()
        for name in names:
            driver.require(re.fullmatch(r"[a-zA-Z0-9_-]+", name), "isolation")
            config.append("mcp_servers." + name + ".enabled=false")
    args = ["codex", "app-server"]
    for setting in config:
        args.extend(["-c", setting])
    for feature in ["hooks", "apps", "plugins", "multi_agent", "shell_snapshot", "memories", "js_repl", "computer_use", "multi_agent_v2", "code_mode"]:
        args.extend(["--disable", feature])
    local = {"disabled": names, "profile": "office", "sources": sources, "cmd": args, "archive": req.get("archive")}
    result = driver.main(req, local)
    if req["action"] == "probe":
        packages = sorted((p.name, p.version) for p in importlib.metadata.distributions())
        result["environment"] = dict(local=True, platform=platform.platform(), python=sys.version,
                                     codex=result["version"], globalInstructions=[
                                         hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in sources],
                                     dependencies=hashlib.sha256(json.dumps(packages).encode()).hexdigest())
        if str(tools) in roots:
            files = sorted(tools.rglob("*"))
            driver.require(all(not f.is_symlink() and (f.is_file() or f.is_dir()) for f in files), "dependencies")
            hashes = [(str(f.relative_to(tools)), hashlib.sha256(f.read_bytes()).hexdigest())
                      for f in files if f.is_file()]
            result["environment"]["pdfTools"] = hashlib.sha256(json.dumps(hashes).encode()).hexdigest()
    return result


def main(req):
    driver.require(sys.platform == "darwin" and sys.version_info >= (3, 12), "platform")
    signal.alarm(40 if req["action"] == "probe" else 300)
    with tempfile.TemporaryDirectory(prefix="office-", dir=Path.cwd()) as tmp:
        root = Path(tmp)
        driver.ROOT = root / "workspace"
        driver.ROOT.mkdir()
        driver.HARNESS = driver.ROOT / "AGENTS.md"
        os.chdir(driver.ROOT)
        if req["action"] == "judge":
            return grade(req, root)
        return codex(req)


if __name__ == "__main__":
    try:
        print(json.dumps(main(json.load(sys.stdin)), allow_nan=False, ensure_ascii=False))
    except ValueError as err:
        print(json.dumps(driver.failure(err)))
