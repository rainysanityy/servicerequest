# -----------------------------------------------------------------------------
# Stage 1: Build (Dev-Dependencies, TypeScript-Kompilierung, Tests)
# -----------------------------------------------------------------------------
FROM docker.io/library/node:22-alpine AS build
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
# prebuilt.tar.gz* (optional): fertiges Bündel aus der CI (dist + Produktions-node_modules), für
# Netze ohne Zugang zu npm. scripts/fetch-prebuilt.sh legt es ab; sonst wird hier mit npm gebaut.
COPY package.json package-lock.json* prebuilt.tar.gz* ./
# Paketquelle: Standard npmjs über HTTPS; alternativ interner Spiegel (Nexus/Artifactory) oder HTTP –
# die Integrität sichern die SHA-512-Hashes aus package-lock.json.
ARG NPM_REGISTRY=https://registry.npmjs.org/
# Proxy mit TLS-Inspektion: CA-Bündel des Hosts als Build-Secret (BUILD_CA_BUNDLE), landet nicht im Image
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -f prebuilt.tar.gz ]; then tar -xzf prebuilt.tar.gz && rm prebuilt.tar.gz && touch .prebuilt; exit 0; fi; \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    if [ -f package-lock.json ]; then npm ci --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; else npm install --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; fi
COPY tsconfig.json ./
COPY src ./src
COPY test ./test
COPY migrations ./migrations
# Im CI-Bündel sind Build und Tests bereits gelaufen
RUN if [ -f .prebuilt ]; then test -f dist/server.js; else npm run build && npm test && npm prune --omit=dev; fi
# Ablage für hochgeladene TLS-Zertifikate (Volume "tls"): Backend schreibt, Proxy (Gruppe 101) liest
RUN mkdir -p /out/tls && chmod 0750 /out/tls

# -----------------------------------------------------------------------------
# hardened_malloc (GrapheneOS): Heap-Härtung für Node. Quelle aus fedora-hardening/files/hardened_malloc
# (Build-Kontext „hardened_malloc“). Zwei Fassungen: musl (Laufzeit alpine) und glibc (Laufzeit distroless,
# gebaut im offiziellen gcc-Image – Debian 12 hat gcc 12, die Quelle braucht C23; die Bibliothek braucht nur glibc ab 2.25).
# -----------------------------------------------------------------------------
FROM docker.io/library/node:22-alpine AS hardened-malloc-musl
ARG APK_HTTP=0
RUN --mount=type=secret,id=build_ca,required=false \
    if [ "$APK_HTTP" = 1 ]; then sed -i 's#^https://#http://#' /etc/apk/repositories; fi; \
    if [ -s /run/secrets/build_ca ]; then export SSL_CERT_FILE=/run/secrets/build_ca; fi; \
    apk add --no-cache build-base \
    || echo "WARNUNG: Alpine-Paketquelle nicht erreichbar – hardened_malloc wird NICHT eingebaut (verify.sh meldet es)"
COPY --from=hardened_malloc . /src
RUN mkdir -p /out && if command -v make >/dev/null; then \
      make -C /src -s -j"$(nproc)" CONFIG_NATIVE=false CONFIG_CXX_ALLOCATOR=false VARIANT=default \
      && install -m 0755 /src/out/libhardened_malloc.so /out/libhardened_malloc.so; fi

FROM docker.io/library/gcc:15 AS hardened-malloc-glibc
COPY --from=hardened_malloc . /src
RUN make -C /src -s -j"$(nproc)" CONFIG_NATIVE=false CONFIG_CXX_ALLOCATOR=false VARIANT=default \
 && install -D -m 0755 /src/out/libhardened_malloc.so /out/libhardened_malloc.so

# -----------------------------------------------------------------------------
# Stage 2a: Runtime-Alternative "alpine" – nur wenn gcr.io nicht erreichbar ist
# (BACKEND_RUNTIME=alpine). Offizielles node-Image von Docker Hub, npm/yarn entfernt,
# gleiche Pfade und gleicher Einstiegspunkt wie distroless, non-root.
# -----------------------------------------------------------------------------
FROM docker.io/library/node:22-alpine AS alpine
# APK_HTTP=1: Alpine-Spiegel über HTTP (Pakete sind signiert, apk prüft die Signaturen)
ARG APK_HTTP=0
RUN --mount=type=secret,id=build_ca,required=false \
    if [ "$APK_HTTP" = 1 ]; then sed -i 's#^https://#http://#' /etc/apk/repositories; fi; \
    if [ -s /run/secrets/build_ca ]; then export SSL_CERT_FILE=/run/secrets/build_ca; fi; \
    { apk upgrade --no-cache || echo "WARNUNG: apk upgrade nicht möglich (Alpine-Spiegel gesperrt) – Basis-Image unverändert"; } \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn* \
 && mkdir -p /nodejs/bin && ln -s /usr/local/bin/node /nodejs/bin/node
WORKDIR /app
ENV NODE_ENV=production NODE_OPTIONS="--disable-proto=delete"
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Dokumentation (Admin → Dokumente): PDFs und Markdown-Köpfe aus dem Repository, Build-Kontext "docs"
# (docker-compose: additional_contexts; docker build: --build-context docs=./docs)
COPY --from=docs pdf ./docs/pdf
COPY --from=docs src ./docs/src
COPY migrations ./migrations
COPY --from=build --chown=65532:101 /out/tls /tls
# hardened_malloc für alle Prozesse im Container (Prüfung: verify.sh → „hardened_malloc: Container“)
# (fehlt die Bibliothek, weil die Paketquelle nicht erreichbar war, ignoriert der Lader LD_PRELOAD)
COPY --from=hardened-malloc-musl /out/ /usr/local/lib/
ENV LD_PRELOAD=/usr/local/lib/libhardened_malloc.so
USER 65532:65532
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/node"]
CMD ["dist/server.js"]

# -----------------------------------------------------------------------------
# Stage 2: Runtime – distroless (keine Shell, kein Paketmanager), non-root – Standard
# -----------------------------------------------------------------------------
FROM gcr.io/distroless/nodejs22-debian12:nonroot AS distroless
LABEL org.opencontainers.image.title="srp-backend" \
      org.opencontainers.image.description="IT-Service-Request-Portal API" \
      org.opencontainers.image.version="1.2.0"
WORKDIR /app
ENV NODE_ENV=production NODE_OPTIONS="--disable-proto=delete"
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Dokumentation (Admin → Dokumente): PDFs und Markdown-Köpfe aus dem Repository, Build-Kontext "docs"
# (docker-compose: additional_contexts; docker build: --build-context docs=./docs)
COPY --from=docs pdf ./docs/pdf
COPY --from=docs src ./docs/src
COPY migrations ./migrations
COPY --from=build --chown=65532:101 /out/tls /tls
# hardened_malloc für alle Prozesse im Container (Prüfung: verify.sh → „hardened_malloc: Container“)
# (fehlt die Bibliothek, weil die Paketquelle nicht erreichbar war, ignoriert der Lader LD_PRELOAD)
COPY --from=hardened-malloc-glibc /out/ /usr/local/lib/
ENV LD_PRELOAD=/usr/local/lib/libhardened_malloc.so
USER 65532:65532
EXPOSE 3000
CMD ["dist/server.js"]
