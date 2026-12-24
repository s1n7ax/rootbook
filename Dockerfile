# The app is built on the builder's own kind of machine, for the machine it will
# run on, so an image for ARM needs no emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS program
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
COPY internal/ internal/
COPY web/embed.go web/
COPY --from=web /src/web/dist/ web/dist/
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags='-s -w' -o /rootbook .
RUN mkdir /data

FROM scratch
LABEL org.opencontainers.image.source=https://github.com/s1n7ax/rootbook
LABEL org.opencontainers.image.description="The records of one person's trees, with reminders"
LABEL org.opencontainers.image.licenses=GPL-3.0-only
# For the rain forecast and the push services, which are reached over HTTPS.
COPY --from=program /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=program /rootbook /rootbook
COPY --from=program --chown=65532:65532 /data /data
USER 65532:65532
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["/rootbook"]
