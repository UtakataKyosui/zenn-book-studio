#!/usr/bin/env bash
# Packs every publishable workspace package, installs the tarballs into an empty npm project,
# and checks that the CLI serves the built client and the editor assets.
# Run after `vp run -r build`.
# Pass an absolute output directory to retain the verified tarballs for publishing.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
server=''
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

archives=${1:-"$work/tgz"}
mkdir -p "$archives"
archives=$(cd "$archives" && pwd)
if [ -n "$(ls -A "$archives")" ]; then
  echo "Package output directory must be empty: $archives" >&2
  exit 1
fi
for dir in packages/github-content-store packages/manuscript packages/core packages/mcp apps/studio; do
  (cd "$root/$dir" && pnpm pack --pack-destination "$archives/$(basename "$dir")" >/dev/null)
done
for archive in "$archives"/*/*.tgz; do
  if [[ "$(tar -xOzf "$archive" package/package.json)" == *'workspace:'* ]]; then
    echo "workspace: protocol leaked into $archive" >&2
    exit 1
  fi
done

mkdir -p "$work/app" "$work/manuscripts/books/demo"
printf "title: 本\nchapters: [intro]\n" > "$work/manuscripts/books/demo/config.yaml"
printf -- "---\ntitle: 章\n---\n\n本文\n\n:::message\n注意書き\n:::\n" > "$work/manuscripts/books/demo/intro.md"
cd "$work/app"
npm init -y >/dev/null
npm install --no-audit --no-fund "$archives"/*/*.tgz
./node_modules/.bin/zenn-book-studio --help
./node_modules/.bin/zenn-book-mcp --help
# Check both published CLI entry points over the MCP stdio protocol.
node "$root/scripts/verify-mcp.mjs" ./node_modules/.bin/zenn-book-mcp "$work/manuscripts"
node "$root/scripts/verify-mcp.mjs" ./node_modules/.bin/zenn-book-studio "$work/manuscripts" mcp
node --input-type=module -e "
import { openLibrary, renderZenn, renderBookPdf } from '@utakatakyosui/zenn-book-core';
import { openGithubLibrary } from '@utakatakyosui/zenn-book-core/github';
import { protectMarkdown, restoreMarkdown } from '@utakatakyosui/zenn-manuscript';
import { GithubStore, createPullRequest } from '@utakatakyosui/github-content-store';
if (![openLibrary, renderZenn, renderBookPdf, openGithubLibrary, protectMarkdown, restoreMarkdown, GithubStore, createPullRequest].every(fn => typeof fn === 'function')) process.exit(1);
"

port=45310
PORT=$port ZENN_PORT=45311 ./node_modules/.bin/zenn-book-studio "$work/manuscripts" &
server=$!
for _ in $(seq 1 50); do
  curl -sf -o /dev/null "http://127.0.0.1:$port/" && break
  sleep 0.2
done
asset=$(curl -sf "http://127.0.0.1:$port/" | sed -n 's|.*src="\(/assets/[^"]*\.js\)".*|\1|p')
for path in / "$asset" /vendor/vditor/dist/index.css /vendor/vditor/dist/js/lute/lute.min.js /api/library "/api/book.pdf?book=demo"; do
  curl -sf -o /dev/null "http://127.0.0.1:$port$path" || { echo "GET $path failed" >&2; exit 1; }
  echo "GET $path ok"
done
