#!/bin/sh
set -eu
dir=${0%/*}
unset NODE_OPTIONS NODE_PATH NODE_COMPILE_CACHE
if [ ! -f "$dir/node" ] || [ ! -f "$dir/bootstrap.mjs" ]; then
  echo '{"protocol":1,"status":"blocked","error":{"code":"MISSING_RUNTIME","recovery":"Restore the complete Codex Plugin."}}'
  exit 1
fi
if [ ! -x "$dir/node" ] || [ ! -r "$dir/bootstrap.mjs" ]; then
  echo '{"protocol":1,"status":"blocked","error":{"code":"RUNTIME_PERMISSION","recovery":"Check Plugin execution permissions with the host."}}'
  exit 1
fi
exec "$dir/node" "$dir/bootstrap.mjs" "$@"
