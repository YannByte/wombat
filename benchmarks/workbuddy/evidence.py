"""Read only the local receipts exported by the CLI. Never infer storage paths."""
import json
from pathlib import Path

from office import digest


def evidence(root, trial):
    trace = trial["trace"]
    file = Path(trace["detailPath"])
    if (not trace["complete"] or not file.is_absolute() or file.is_symlink()
            or not file.resolve().is_relative_to((root.parent / "data").resolve())
            or not file.is_file() or file.stat().st_size > 96 * 1024**2):
        raise ValueError("Missing or incomplete execution evidence")
    raw = file.read_bytes()
    if digest(raw) != trace["detailSha256"]:
        raise ValueError("Execution evidence changed")
    return json.loads(raw)


def trajectory(details):
    """WorkBuddy consumes action records. Preserve commands, including failed attempts."""
    timeline = details["timeline"]
    if any(row.get("type") == "tool/call" for row in timeline):
        return tool_trajectory(timeline)
    actions = []
    commands = {row["itemId"]: row for row in details["commands"]}
    changes = {row["item"]["id"]: row["item"] for row in details["timeline"]
               if row["method"] == "item/completed" and row.get("item", {}).get("type") == "fileChange"}
    for event in details["events"]:
        if event["phase"] != "finished":
            continue
        key = event["itemId"]
        if event["kind"] == "command":
            actions.append(dict(type="tool_call", name="shell", arguments={"command": commands.pop(key)["command"]},
                                exitCode=event["exitCode"]))
        elif event["kind"] == "fileChange":
            entries = changes.pop(key)["changes"]
            if not entries:
                raise ValueError("Missing file action")
            for change in entries:
                kind = change["kind"]
                name = {"add": "create", "update": "edit", "delete": "delete"}[kind["type"]]
                args = {"path": change["path"]}
                if kind.get("movePath"):
                    args["destination"] = kind["movePath"]
                actions.append(dict(type="tool_call", name=name, arguments=args))
        else:
            raise ValueError("Unknown execution action")
    if commands or changes or not actions:
        raise ValueError("Incomplete action log")
    return "".join(json.dumps(action, ensure_ascii=False) + "\n" for action in actions)


def tool_trajectory(timeline):
    """Use the CLI's sealed tool events, never an Agent's session files."""
    actions, pending, seen = [], {}, set()
    for row in timeline:
        if row.get("type") == "tool/call":
            key = row["callId"]
            if key in seen or not isinstance(row.get("arguments"), dict):
                raise ValueError("Invalid tool call")
            seen.add(key)
            action = dict(type="tool_call", name=row["tool"], arguments=row["arguments"])
            actions.append(action)
            pending[key] = action
        elif row.get("type") == "tool/result":
            action = pending.pop(row["callId"], None)
            if not action or action["name"] != row["tool"]:
                raise ValueError("Unmatched tool result")
            action["failed"] = row["failed"]
            if "exitCode" in row:
                action["exitCode"] = row["exitCode"]
    if pending or not actions:
        raise ValueError("Incomplete action log")
    return "".join(json.dumps(action, ensure_ascii=False) + "\n" for action in actions)
