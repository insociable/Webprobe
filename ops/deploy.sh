#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/env
. "${SCRIPT_DIR}/env"
# shellcheck source=ops/lib.sh
. "${SCRIPT_DIR}/lib.sh"

WEBPROBE_DRY_RUN=0
SOURCE_DIR=""

usage() {
  cat <<'EOF'
Usage: ops/deploy.sh [--dry-run] [--source DIR]

Build a versioned release, migrate, switch the current symlink, restart
webprobe-web and webprobe-worker, then smoke-test. Rolls the symlink back
automatically if smoke checks fail.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      WEBPROBE_DRY_RUN=1
      shift
      ;;
    --source)
      SOURCE_DIR="${2:-}"
      [[ -n "${SOURCE_DIR}" ]] || webprobe_die "--source requires a directory"
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      webprobe_die "unknown argument: $1"
      ;;
  esac
done

webprobe_refuse_root
if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
  webprobe_require_cmd git find sort awk readlink
else
  webprobe_require_cmd git pnpm curl sha256sum pg_dump systemctl ln mv readlink find sort awk
fi

if [[ -z "${SOURCE_DIR}" ]]; then
  SOURCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
fi
[[ -d "${SOURCE_DIR}" ]] || webprobe_die "source directory not found"

FULL_SHA="$(git -C "${SOURCE_DIR}" rev-parse HEAD)"
SHA12="$(webprobe_sha12 "${FULL_SHA}")"
RELEASE_DIR="${WEBPROBE_RELEASES}/${SHA12}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PREVIOUS="$(webprobe_current_target)"

echo "deploy_sha=${SHA12}"
echo "release_dir=${RELEASE_DIR}"

if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
  echo "dry-run: prepare ${RELEASE_DIR} from ${SOURCE_DIR}"
  echo "dry-run: pnpm install --frozen-lockfile && pnpm build"
  echo "dry-run: backup then pnpm --filter @agency-saas/db db:migrate"
  echo "dry-run: atomic switch current -> ${RELEASE_DIR}"
  webprobe_restart_app
  webprobe_smoke
  webprobe_prune_releases
  exit 0
fi

mkdir -p "${WEBPROBE_RELEASES}" "${WEBPROBE_BACKUP_ROOT}"

if [[ ! -d "${RELEASE_DIR}" ]]; then
  git clone --local --no-hardlinks "${SOURCE_DIR}" "${RELEASE_DIR}"
  git -C "${RELEASE_DIR}" checkout --detach "${FULL_SHA}"
fi

printf '%s\n' "${FULL_SHA}" >"${RELEASE_DIR}/REVISION"

(
  cd "${RELEASE_DIR}"
  pnpm install --frozen-lockfile
  pnpm build
)

webprobe_backup_db "${STAMP}"

(
  cd "${RELEASE_DIR}"
  pnpm --filter @agency-saas/db db:migrate
)

webprobe_atomic_switch "${RELEASE_DIR}"
webprobe_restart_app

if ! webprobe_smoke; then
  echo "smoke checks failed; rolling back symlink" >&2
  if [[ -n "${PREVIOUS}" ]]; then
    webprobe_atomic_switch "${PREVIOUS}"
    webprobe_restart_app
    webprobe_smoke || webprobe_die "rollback smoke checks also failed"
  fi
  exit 1
fi

webprobe_prune_releases
echo "deploy_ok=${SHA12}"
