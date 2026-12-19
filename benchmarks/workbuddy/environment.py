"""Resolve the exact CLI and native tools before creating any Office tasks."""
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path


def file_hash(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def cli():
    if entry := os.environ.get("WOMBAT_BENCH_CLI"):
        script = Path(entry).resolve(strict=True)
        node = Path(shutil.which("node") or "missing-node").resolve(strict=True)
        if script.name != "wombat.js":
            raise ValueError("Set WOMBAT_BENCH_CLI to the built wombat.js")
    else:
        launcher = Path(shutil.which("wombat") or "missing-wombat").resolve(strict=True)
        managed = launcher.parent.parent / "lib/wombat"
        release = (managed / "current.txt").read_text().strip()
        if not release or release in (".", "..") or Path(release).name != release:
            raise ValueError("Invalid managed CLI release")
        package = managed / "versions" / release
        script, node = package / "lib/wombat.js", package / "runtime/node"
    files = [node, script, *sorted(script.parent.glob("wombat-*.js"))]
    identity = hashlib.sha256(json.dumps([(f.name, file_hash(f)) for f in files]).encode()).hexdigest()
    return [str(node), str(script)], identity


def native_agent():
    binary = Path(shutil.which("codex") or "missing-codex").resolve(strict=True)
    override = os.environ.get("WOMBAT_CODEX_BIN")
    if override and Path(override).resolve() != binary:
        raise ValueError("Custom Codex launchers are not allowed for Office trials")
    with binary.open("rb") as stream:
        if stream.read(4).hex() not in {"cffaedfe", "feedfacf", "cafebabe", "cafebabf"}:
            raise ValueError("Use the native macOS Codex executable without a login wrapper")
    if not (os.environ.get("CODEX_API_KEY") or os.environ.get("OPENAI_API_KEY")):
        raise ValueError("An independent model credential is required. Do not link personal login files.")
    return binary


def trial_environment():
    binary = native_agent()
    pdf = os.environ.get("WOMBAT_BENCH_PDFTOTEXT") or shutil.which("pdftotext")
    if not pdf or not Path(pdf).is_absolute():
        raise ValueError("Set WOMBAT_BENCH_PDFTOTEXT to the trusted absolute path of pdftotext")
    tools = {"python3": str(Path(sys.executable).resolve(strict=True)),
             "pdftotext": str(Path(pdf).resolve(strict=True))}
    if not all(Path(p).is_file() and os.access(p, os.X_OK) for p in tools.values()):
        raise ValueError("Missing executable Office tools")
    pdfinfo = Path(tools["pdftotext"]).with_name("pdfinfo")
    if pdfinfo.is_file():
        tools["pdfinfo"] = str(pdfinfo.resolve(strict=True))
    return {"WOMBAT_CODEX_BIN": str(binary), "WOMBAT_TOOLS": json.dumps(tools)}


def bind_build(root, executor='dsh'):
    _, build = cli()
    data = {"cli": build, "executor": executor}
    for name in ("p0.py", "judge.py", "office.py", "evidence.py", "environment.py"):
        data[name] = file_hash(Path(__file__).with_name(name))
    file = root / "environment.json"
    # Caller holds the run lock. Do not adopt a pre-existing unidentified trial.
    if file.exists():
        if json.loads(file.read_bytes()) != data:
            raise ValueError("CLI or benchmark changed. Use a new run directory.")
    elif any(root.glob("*/case.json")):
        raise ValueError("Cannot resume an unidentified experiment")
    else:
        file.write_text(json.dumps(data) + "\n")
    return build
