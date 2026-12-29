#!/bin/sh
# Run inside the scanner container. Default is read-only.
set -eu
mode=${1:-check}
case "$mode" in check|reload) ;; *) exit 64 ;; esac
query() { printf '%s\n' "$1" | nc -w 4 127.0.0.1 3310; }
consistent() {
  live=$(query VERSION) || return 1
  disk=$(freshclam --version) || return 1
  case "$live" in 'ClamAV '*/*/*) ;; *) return 1 ;; esac
  test "$live" = "$disk" && test "$(query PING)" = PONG
}
if consistent; then echo 'Motor and disk agree'; exit 0; fi
test "$mode" = reload || exit 1
# Do not repeatedly reload a busy scanner. Keep it out of service on failure.
test "$(query RELOAD)" = RELOADING || exit 2
i=0
while test "$i" -lt 36; do
  sleep 5
  if consistent; then echo 'Reload verified'; exit 0; fi
  i=$((i+1))
done
exit 3
