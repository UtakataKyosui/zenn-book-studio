#!/usr/bin/env bash
# Reuse a successful check only for the same tracked tree and execution environment.
set -euo pipefail

suite=$1
tree=$(git rev-parse 'HEAD^{tree}')
node_version=$(vp exec node --version)
vp_version=$(vp --version)
pnpm_version=$(pnpm --version)
platform=$(uname -sm)
os_release=$(cat /etc/os-release)
fingerprint=$(
  printf '%s\n' "$tree" "$node_version" "$vp_version" "$pnpm_version" \
    "$platform" "$os_release" "${ImageOS:-unknown}" "${ImageVersion:-unknown}" \
    | sha256sum | cut -d ' ' -f 1
)
echo "key=ci-success-v1-$suite-$fingerprint" >> "$GITHUB_OUTPUT"
mkdir -p "$RUNNER_TEMP/ci-success"
echo "$fingerprint" > "$RUNNER_TEMP/ci-success/passed"
# actions/cache saves this marker only after the entire job succeeds.
