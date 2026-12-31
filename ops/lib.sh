#!/usr/bin/env bash
# Shared helpers for versioned deploy and rollback. Sourced, not executed.

webprobe_die() {
  echo "$*" >&2
  exit 1
}

webprobe_refuse_root() {
  if [[ "${EUID}" -eq 0 ]]; then
    webprobe_die "refuse to run as root; use the unprivileged pilot account"
  fi
}

webprobe_require_cmd() {
  local cmd
  for cmd in "$@"; do
    command -v "${cmd}" >/dev/null 2>&1 || webprobe_die "missing required command: ${cmd}"
  done
}

webprobe_sha12() {
  local sha="$1"
  [[ "${sha}" =~ ^[0-9a-f]{7,40}$ ]] || webprobe_die "invalid git sha"
  printf '%s\n' "${sha:0:12}"
}

webprobe_current_target() {
  if [[ -L "${WEBPROBE_CURRENT}" ]]; then
    readlink -f "${WEBPROBE_CURRENT}"
  elif [[ -d "${WEBPROBE_CURRENT}" ]]; then
    printf '%s\n' "${WEBPROBE_CURRENT}"
  else
    printf '\n'
  fi
}

webprobe_atomic_switch() {
  local target="$1"
  local tmp="${WEBPROBE_CURRENT}.tmp"
  ln -sfn "${target}" "${tmp}"
  mv -Tf "${tmp}" "${WEBPROBE_CURRENT}"
}

webprobe_restart_app() {
  if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
    echo "dry-run: systemctl --user restart ${WEBPROBE_WEB_UNIT} ${WEBPROBE_WORKER_UNIT}"
    return 0
  fi
  systemctl --user restart "${WEBPROBE_WEB_UNIT}" "${WEBPROBE_WORKER_UNIT}"
}

webprobe_smoke() {
  local path
  local url
  local status
  local host="${WEBPROBE_SMOKE_HOST:-webprobe.fr}"
  if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
    echo "dry-run: smoke ${WEBPROBE_SMOKE_BASE}"
    return 0
  fi
  for path in / /sign-in /etat-du-service /robot /api/health/ready; do
    url="${WEBPROBE_SMOKE_BASE}${path}"
    curl -fsS -H "Host: ${host}" -o /dev/null --max-time 20 "${url}" || return 1
  done

  url="${WEBPROBE_SMOKE_BASE}/api/auth/sign-in/email-otp"
  status="$(
    curl -sS -o /dev/null -w '%{http_code}' --max-time 20 \
      -H "Host: ${host}" \
      -H "Content-Type: application/json" \
      -X POST \
      --data '{}' \
      "${url}"
  )" || return 1
  if [[ ! "${status}" =~ ^4[0-9][0-9]$ ]]; then
    echo "auth smoke expected HTTP 4xx from ${url}, got ${status}" >&2
    return 1
  fi
}

webprobe_backup_db() {
  local stamp="$1"
  local dest="${WEBPROBE_BACKUP_ROOT}/db-${stamp}"
  local dump="${dest}/database.dump"
  local revision="${dest}/revision"

  if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
    echo "dry-run: backup ${dest}"
    return 0
  fi

  [[ -n "${DATABASE_URL:-}" ]] || webprobe_die "DATABASE_URL is required for backup"
  mkdir -p "${dest}"
  chmod 700 "${dest}"
  pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${dump}"
  printf '%s\n' "${stamp}" >"${revision}"
  (
    cd "${dest}" || exit 1
    sha256sum database.dump revision >manifest.sha256
  )
  echo "backup_created=${dest}"
}

webprobe_prune_releases() {
  local keep="${WEBPROBE_RELEASE_KEEP}"
  local current_real
  local dir
  local count=0

  [[ "${keep}" =~ ^[0-9]+$ && "${keep}" -ge 2 ]] || webprobe_die "WEBPROBE_RELEASE_KEEP must be an integer >= 2"
  current_real="$(webprobe_current_target)"
  [[ -d "${WEBPROBE_RELEASES}" ]] || return 0

  mapfile -t dirs < <(find "${WEBPROBE_RELEASES}" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -nr | awk '{print $2}')
  for dir in "${dirs[@]}"; do
    count=$((count + 1))
    if [[ "${count}" -le "${keep}" ]]; then
      continue
    fi
    if [[ -n "${current_real}" && "$(readlink -f "${dir}")" == "${current_real}" ]]; then
      continue
    fi
    if [[ "${WEBPROBE_DRY_RUN}" == "1" ]]; then
      echo "dry-run: remove old release ${dir}"
    else
      rm -rf "${dir}"
    fi
  done
}
