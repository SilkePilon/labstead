#!/bin/sh
set -eu

data="${LABSTEAD_DATA:-/data}"
port="${LABSTEAD_PORT:-7456}"

say() { echo "labstead: $*" >&2; }

socket_path() {
  case "${DOCKER_HOST:-}" in
    unix://*) echo "${DOCKER_HOST#unix://}" ;;
    '') echo /var/run/docker.sock ;;
  esac
}

program() {
  set -- node --disable-warning=ExperimentalWarning /app/main.js "$@"
  if [ "$(id -u)" != 0 ]; then
    [ -w "$data" ] || { say "User $(id -u) cannot write in $data. Give the folder to this user."; exit 1; }
    exec "$@"
  fi

  user="${PUID:-1000}"
  group="${PGID:-1000}"
  groups="$group"
  socket="$(socket_path)"
  if [ -n "$socket" ] && [ -S "$socket" ]; then
    owner="$(stat -Lc %u "$socket")"
    owners="$(stat -Lc %g "$socket")"
    if [ $((0$(stat -Lc %a "$socket") & 060)) -ne $((060)) ] && [ "$owner" != "$user" ]; then
      say "Only user $owner can use the Docker socket, so this runs as user $owner."
      user="$owner"
    fi
    [ "$owners" = "$group" ] || groups="$groups,$owners"
  fi

  mkdir -p "$data" 2>/dev/null || true
  if [ "$(stat -Lc %u "$data")" != "$user" ]; then
    chown -R "$user:$group" "$data" || { say "The owner of $data cannot be changed to $user. Set PUID and PGID to its owner."; exit 1; }
  fi
  export HOME="$data"
  if [ "$user" = 0 ]; then exec "$@"; fi
  exec setpriv --reuid "$user" --regid "$group" --groups "$groups" --inh-caps=-all --no-new-privs "$@"
}

case "${1:-start}" in
  health) exec wget -q -T 4 -O /dev/null "http://127.0.0.1:$port/health" ;;
  start | reset-login | version | help | -*) program "$@" ;;
  *) exec "$@" ;;
esac
