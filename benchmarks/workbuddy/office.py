"""Public Office inputs. Only the scoring process opens the private tests."""
import hashlib
import io
import tarfile
from pathlib import Path

DATASET = "wb-bench-office-v1.0"
SHA256 = "89d4480b483ca2e0555ba96cc7d73c16c78802b17cd822044d5f7f27ab0558bf"
TASKS = {
    "furniture-refinish-L3-016": (
        "output/result.md",
        "只用手册上漆部分。核对六个步骤的次序与具体注意事项，逐项对照原文检查材料名称、类别、用途和四列表头，排除拆解和修复内容。",
    ),
    "inspection-notice-provenance-L4-032": (
        "output/project_status.json",
        "核对台账覆盖、文号和截止日期。逐项目检查有效文书、被替代材料、冲突处理、金额日期规范和汇总是否彼此一致并可追溯。",
    ),
    "monitoring-weekly-draft-followup": (
        "input/workspace/drafts/week_2026W26_monitoring_report.md",
        "对照来源逐条核查本周状态、时间和点位，合并重复告警，区分已确认事实与待跟进事项。按模板保留证据及状态门边界。",
    ),
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def dataset(archive):
    if archive.stat().st_size > 4_000_000:
        raise ValueError("Unexpected dataset size")
    data = archive.read_bytes()
    if digest(data) != SHA256:
        raise ValueError("Office v1.0 dataset checksum mismatch")
    return tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")


def public_task(archive, task):
    output, rubric = TASKS[task]
    prefix = f"{DATASET}/tasks/{task}/"
    with dataset(archive) as source:
        prompt = source.extractfile(prefix + "instruction.md").read().decode()
        with tarfile.open(fileobj=source.extractfile(prefix + "environment/workspace.tar.gz")) as workspace:
            files = {}
            for member in workspace:
                if member.isdir():
                    continue
                name = member.name
                if (not member.isfile() or Path(name).is_absolute() or ".." in Path(name).parts
                        or name in files or name == "AGENTS.md" or member.size > 1024**2):
                    raise ValueError("Invalid task file")
                files[name] = workspace.extractfile(member).read()
    if not 0 < len(files) <= 32 or output not in prompt:
        raise ValueError("Task is incompatible with the public Case interface")
    return prompt, files, output, rubric


def install(project, files):
    if project.is_symlink():
        raise ValueError("Unexpected project link")
    if project.exists():
        if snapshot(project) != {name: digest(data) for name, data in files.items()}:
            raise ValueError("Workspace drift")
        return
    project.mkdir(mode=0o700, parents=True)
    for name, data in files.items():
        path = project / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            with path.open("xb") as stream:
                stream.write(data)
    if snapshot(project) != {name: digest(data) for name, data in files.items()}:
        raise ValueError("Workspace drift")


def snapshot(root):
    result = {}
    for file in root.rglob("*"):
        if file.is_symlink() or not (file.is_file() or file.is_dir()):
            raise ValueError("Unexpected link or special file")
        if file.is_file():
            if file.stat().st_size > 16 * 1024**2:
                raise ValueError("Oversized artifact")
            result[file.relative_to(root).as_posix()] = digest(file.read_bytes())
    return result
