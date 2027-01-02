#!/usr/bin/env bash
# 通信とシステムのフォントがない状態で、コマンドを動かします（Linux、root が必要）。
# KEEP_FONTS=1 なら、通信だけを切ります。フォントが 1 つもないと、WebKitGTK の画面が落ちるためです。
# 例: sudo apps/desktop/scripts/isolated.sh node apps/desktop/scripts/verify-runtime.mjs <同梱物>
set -euo pipefail
if [ "${ISOLATED:-}" != 1 ]; then
  # プロキシの設定が残ると、自分自身への通信まで外に向かいます。
  unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
  ISOLATED=1 exec unshare --net --mount -- "$0" "$@"
fi
# ip コマンドがない環境でも動くように、ループバックは Python で有効にします。
python3 -I - <<'PY'
import fcntl, socket, struct
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
    fcntl.ioctl(s, 0x8914, struct.pack("16sh14x", b"lo", 0x1 | 0x40))
PY
if [ "${KEEP_FONTS:-}" != 1 ]; then
  for fonts in /usr/share/fonts /usr/local/share/fonts "$HOME/.local/share/fonts" "$HOME/.fonts"; do
    if [ -d "$fonts" ]; then mount -t tmpfs none "$fonts"; fi
  done
fi
if timeout 3 bash -c '</dev/tcp/1.1.1.1/443' 2>/dev/null; then
  echo "通信が切れていません" >&2
  exit 1
fi
exec "$@"
