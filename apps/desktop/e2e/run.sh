#!/usr/bin/env bash
# 仮の画面とウィンドウマネージャーの中で、E2E を動かします（Linux）。引数は node --test に渡します。
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${INSIDE:-}" != 1 ]; then
  unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
  INSIDE=1 exec xvfb-run -a -s "-screen 0 1400x1000x24" dbus-run-session -- "$PWD/e2e/run.sh" "$@"
fi
openbox &
trap 'kill %1' EXIT
node --test --test-concurrency=1 "$@" e2e/*.test.mjs
