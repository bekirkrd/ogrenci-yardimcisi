#!/bin/sh
# Staging only. Use the candidate image's unprivileged user and dedicated volume.
set -eu
test "$(id -u)" != 0
grep -q '^NotifyClamd /etc/clamav/clamd.conf$' /etc/clamav/freshclam.conf
# Fail closed if the initial update cannot be verified.
freshclam --stdout
freshclam --daemon --foreground --checks=12 --stdout &
updater=$!
clamd --foreground=true &
engine=$!
shutdown() {
  kill "$engine" "$updater" 2>/dev/null || true
  wait "$engine" 2>/dev/null || true
  wait "$updater" 2>/dev/null || true
}
trap shutdown EXIT
trap 'exit 0' INT TERM
while kill -0 "$engine" && kill -0 "$updater"; do sleep 3; done
exit 1
