FROM golang:1.26-alpine@sha256:4d2cf55d41880773be5cf6ad35fbdd53d3555d44e476a7892594482eac973bbe AS builder
# Upstream gosu 1.20, commit 29b939aa5bd4dc588af765b8248f6e39150d2565.
RUN CGO_ENABLED=0 GOTOOLCHAIN=local go install -trimpath -ldflags="-X main.Version=1.20" github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4
FROM postgres:16.16-trixie@sha256:ecbbbb0453093dc78b6b392958709fe7a7c631c1e860f0123ef4938c2c5246ea
# Remove only image-build signing tools. Keep Debian repository verification.
RUN set -eu; \
    packages="gnupg dirmngr gnupg-l10n gpg gpg-agent gpgsm gpgconf"; \
    test "$(apt-get -s purge $packages | awk '/^Purg /{print $2}' | sort)" = "$(printf '%s\n' $packages | sort)"; \
    DEBIAN_FRONTEND=noninteractive apt-get -y --no-download purge $packages; \
    command -v sqv; postgres --version; pg_restore --version; apt-get check
COPY --from=builder /go/bin/gosu /usr/local/bin/gosu
RUN test "$(gosu postgres id -un)" = postgres && gosu --version
USER postgres
HEALTHCHECK --interval=10s --timeout=5s CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
