ARG BASE
FROM ${BASE}
# Use the existing signed distribution repositories. Preserve user and entrypoint.
RUN apk upgrade --no-cache
ARG SERVICE_USER=nobody
RUN if [ "$SERVICE_USER" = clamav ]; then \
      install -d -o clamav -g clamav -m 775 /run/clamav && \
      test "$(readlink -f /var/lock)" = /run/lock && \
      sed -i 's|ln -f -s "/run/lock" "/var/lock"|test "$(readlink -f /var/lock)" = /run/lock|' /init; \
    fi
USER ${SERVICE_USER}
HEALTHCHECK --interval=30s --timeout=5s --retries=5 --start-period=180s CMD \
  case "$(id -un)" in \
    redis) test "$(redis-cli ping)" = PONG ;; \
    nobody) exec /mailpit readyz ;; \
    clamav) live="$(echo VERSION | nc -w 3 127.0.0.1 3310)" && \
      test -n "$live" && test "$live" = "$(freshclam --version)" ;; \
    *) exit 1 ;; \
  esac
