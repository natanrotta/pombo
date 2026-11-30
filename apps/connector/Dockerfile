# syntax=docker/dockerfile:1
# apps/connector/Dockerfile — the WhatsApp connector. Build context = this folder.
#
#   docker build -t pingo-connector apps/connector
#
# The binary is static and runs as PID 1, so SIGTERM reaches its shutdown: it
# waits for the send in progress and closes the sockets without logging out
# (up to 25 s). Keep the orchestrator's grace period above that.

# Go cross-compiles: an amd64 image built on an ARM machine does not emulate the
# compiler.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /connector ./cmd/connector

FROM alpine:3.22
# The TLS roots, to reach WhatsApp and the media addresses.
RUN apk add --no-cache ca-certificates
COPY --from=build /connector /usr/local/bin/connector
ARG APP_VERSION=unknown
ENV APP_VERSION=${APP_VERSION}
# Reachable by the other containers. Never publish this port: whoever has it and
# the token controls every paired number.
ENV CONNECTOR_ADDRESS=0.0.0.0:4455
USER nobody
EXPOSE 4455
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4455/healthz || exit 1
ENTRYPOINT ["connector"]
