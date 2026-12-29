# Evaluation only. Never mount an existing Debian database directory here.
FROM golang:1.26-alpine@sha256:4d2cf55d41880773be5cf6ad35fbdd53d3555d44e476a7892594482eac973bbe AS builder
RUN CGO_ENABLED=0 GOTOOLCHAIN=local go install -trimpath -ldflags="-X main.Version=1.20" github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4
FROM postgres:16.16-alpine3.25@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93
RUN apk upgrade --no-cache
COPY --from=builder /go/bin/gosu /usr/local/bin/gosu
RUN test "$(gosu postgres id -un)" = postgres && gosu --version
USER postgres
HEALTHCHECK --interval=10s --timeout=5s CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
