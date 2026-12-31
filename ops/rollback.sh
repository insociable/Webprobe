#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/env
. "${SCRIPT_DIR}/env"
# shellcheck source=ops/lib.sh
. "${SCRIPT_DIR}/lib.sh"

WEBPROBE_DRY_RUN=0
TARGET_SHA=""

usage() {
  cat <<'EOF'
Usage: ops/rollback.sh [--dry-run] [12-char-sha]

Switch current to a previous release, restart webprobe-web and
webprobe-worker, then smoke-test. Database migrations are not reversed.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      WEBPROBE_DRY_RUN=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      if [[ -n "${TARGET_SHA}" ]]; then
        webprobe_die "unexpected argument: $1"
      fi
      TARGET_SHA="$1"
      shift
      ;;
  esac
done

webprobe_refuse_root
if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
  webprobe_require_cmd find sort awk readlink
else
  webprobe_require_cmd curl systemctl ln mv readlink find sort awk
fi

CURRENT_REAL="$(webprobe_current_target)"
[[ -n "${CURRENT_REAL}" ]] || webprobe_die "current release symlink is missing"

if [[ -z "${TARGET_SHA}" ]]; then
  mapfile -t dirs < <(find "${WEBPROBE_RELEASES}" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -nr | awk '{print $2}')
  for dir in "${dirs[@]}"; do
    if [[ "$(readlink -f "${dir}")" != "${CURRENT_REAL}" ]]; then
      TARGET_SHA="$(basename "${dir}")"
      break
    fi
  done
fi

[[ -n "${TARGET_SHA}" ]] || webprobe_die "no previous release available"
SHA12="$(webprobe_sha12 "${TARGET_SHA}")"
TARGET_DIR="${WEBPROBE_RELEASES}/${SHA12}"
[[ -d "${TARGET_DIR}" ]] || webprobe_die "release not found: ${SHA12}"

echo "rollback_from=$(basename "${CURRENT_REAL}")"
echo "rollback_to=${SHA12}"

if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
  echo "dry-run: atomic switch current -> ${TARGET_DIR}"
  webprobe_restart_app
  webprobe_smoke
  exit 0
fi

webprobe_atomic_switch "${TARGET_DIR}"
webprobe_restart_app

if ! webprobe_smoke; then
  echo "rollback smoke checks failed; restoring previous symlink" >&2
  webprobe_atomic_switch "${CURRENT_REAL}"
  webprobe_restart_app
  exit 1
fi

echo "rollback_ok=${SHA12}"
