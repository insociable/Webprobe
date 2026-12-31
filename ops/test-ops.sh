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
  "${ROOT}/ops/deploy.sh" --dry-run --source "${ROOT}" >"${TMP}/deploy-dry-run.txt"
  grep -q "dry-run:" "${TMP}/deploy-dry-run.txt" || fail "dry-run produced no plan"
fi

# Fake two releases and check rollback dry-run picks the previous one.
mkdir -p "${WEBPROBE_ROOT}/releases/aaaaaaaaaaaa" "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb"
touch -d '2026-01-01 00:00:00 UTC' "${WEBPROBE_ROOT}/releases/aaaaaaaaaaaa"
touch -d '2026-01-02 00:00:00 UTC' "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb"
ln -sfn "${WEBPROBE_ROOT}/releases/bbbbbbbbbbbb" "${WEBPROBE_ROOT}/current"
"${ROOT}/ops/rollback.sh" --dry-run >"${TMP}/rollback-dry-run.txt"
grep -q "rollback_to=aaaaaaaaaaaa" "${TMP}/rollback-dry-run.txt" || fail "rollback did not select previous release"

# Fallback loader reads the four production env files without printing values.
unset WEBPROBE_CONFIG
printf 'WEBPROBE_TEST_PRODUCTION=from-production\n' >"${WEBPROBE_ROOT}/config/production.env"
printf 'WEBPROBE_TEST_WEB=from-web\n' >"${WEBPROBE_ROOT}/config/production-web.env"
printf 'WEBPROBE_TEST_LOGIN=from-login\n' >"${WEBPROBE_ROOT}/config/login.env"
printf 'WEBPROBE_TEST_STRIPE=from-stripe\n' >"${WEBPROBE_ROOT}/config/stripe.env"
# shellcheck source=ops/env
. "${ROOT}/ops/env"
[[ "${WEBPROBE_TEST_PRODUCTION}" == "from-production" ]] || fail "production.env was not loaded"
[[ "${WEBPROBE_TEST_WEB}" == "from-web" ]] || fail "production-web.env was not loaded"
[[ "${WEBPROBE_TEST_LOGIN}" == "from-login" ]] || fail "login.env was not loaded"
[[ "${WEBPROBE_TEST_STRIPE}" == "from-stripe" ]] || fail "stripe.env was not loaded"
[[ -n "${XDG_RUNTIME_DIR}" ]] || fail "XDG_RUNTIME_DIR was not set"

# Prefer the live production loader when it exists and is not this file.
mkdir -p "${WEBPROBE_ROOT}/ops"
printf 'WEBPROBE_TEST_LIVE_LOADER=from-live-loader\n' >"${WEBPROBE_ROOT}/ops/env"
unset WEBPROBE_TEST_LIVE_LOADER
unset WEBPROBE_CONFIG
# shellcheck source=ops/env
. "${ROOT}/ops/env"
[[ "${WEBPROBE_TEST_LIVE_LOADER}" == "from-live-loader" ]] || fail "live production loader was not preferred"

# The smoke helper interpolates Host at runtime.
# shellcheck disable=SC2016
grep -q 'Host: ${host}' "${ROOT}/ops/lib.sh" || fail "smoke tests must send Host: webprobe.fr"
grep -q '/api/auth/sign-in/email-otp' "${ROOT}/ops/lib.sh" || fail "auth smoke test is missing"

echo "ops tests ok"
