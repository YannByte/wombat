# Change state

[中文](core.md) | English

Change state is stored in `changes-v2` under the [local data directory](privacy.en.md). Apply and undo verify candidate revisions and file fingerprints. Writes are serialized per workspace. Each write persists its intent first so it can recover or report a conflict after interruption.

Check records and changes use `checks-v1` and `changes-v1`. The workspace lock serializes verified writes through the shared change module.
