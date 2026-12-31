#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

export WEBPROBE_ROOT="${TMP}/webprobe"
export WEBPROBE_CONFIG="${TMP}/missing.env"
mkdir -p "${WEBPROBE_ROOT}/releases" "${WEBPROBE_ROOT}/config"

# Dry-run must refuse root only when actually root; as a normal user it proceeds.
if [[ "${EUID}" -eq 0 ]]; then
  if "${ROOT}/ops/deploy.sh" --dry-run >/dev/null 2>&1; then
    fail "deploy.sh ran as root"
  fi
else
  "${ROOT}/ops/deploy.sh" --dry-run --source "${ROOT}" >/tmp/webprobe-deploy-dry-run.txt
  grep -q "dry-run:" /tmp/webprobe-deploy-dry-run.txt || fail "dry-run produced no plan"
fi

# Fake two releases and check rollback dry-run picks the previous one.
mkdir -p "${WEBPROBE_ROOT}/releases/aaaaaaaaaaaa" "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb"
touch -d '2026-01-01 00:00:00 UTC' "${WEBPROBE_ROOT}/releases/aaaaaaaaaaaa"
touch -d '2026-01-02 00:00:00 UTC' "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb"
ln -sfn "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb" "${WEBPROBE_ROOT}/current"
"${ROOT}/ops/rollback.sh" --dry-run >/tmp/webprobe-rollback-dry-run.txt
grep -q "rollback_to=aaaaaaaaaaaa" /tmp/webprobe-rollback-dry-run.txt || fail "rollback did not select previous release"

echo "ops tests ok"
