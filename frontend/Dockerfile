# -------- Stage 1: Build --------------------------------------------------
FROM docker.io/library/node:22-alpine AS build
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
# prebuilt.tar.gz* (optional): fertiges dist aus der CI für Netze ohne npm-Zugang (scripts/fetch-prebuilt.sh)
COPY package.json package-lock.json* prebuilt.tar.gz* ./
ARG NPM_REGISTRY=https://registry.npmjs.org/
# Proxy mit TLS-Inspektion: CA-Bündel des Hosts als Build-Secret (BUILD_CA_BUNDLE), landet nicht im Image
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -f prebuilt.tar.gz ]; then exit 0; fi; \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    if [ -f package-lock.json ]; then npm ci --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; else npm install --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; fi
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
# Lokale Laufzeit-Konfiguration (Support-Telefon/-Zeiten aus prod-setup.sh) gilt auch für das CI-Bündel
RUN if [ -f prebuilt.tar.gz ]; then tar -xzf prebuilt.tar.gz && test -f dist/index.html && cp public/config.json dist/config.json; else npm run build; fi

# -----------------------------------------------------------------------------
# hardened_malloc (GrapheneOS): Heap-Härtung für nginx (Oberfläche). Gebaut auf derselben Basis wie die
# Laufzeit (musl), Quelle aus fedora-hardening/files/hardened_malloc (Build-Kontext „hardened_malloc“).
# -----------------------------------------------------------------------------
FROM docker.io/nginxinc/nginx-unprivileged:1.31-alpine AS hardened-malloc
USER root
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

# -------- Stage 2: Runtime (nginx unprivileged, UID 101) ------------------
FROM docker.io/nginxinc/nginx-unprivileged:1.31-alpine
LABEL org.opencontainers.image.title="srp-frontend" org.opencontainers.image.version="1.2.0"
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
# hardened_malloc für alle Prozesse im Container (Prüfung: verify.sh → „hardened_malloc: Container“)
# (fehlt die Bibliothek, weil die Paketquelle nicht erreichbar war, ignoriert der Lader LD_PRELOAD)
COPY --from=hardened-malloc /out/ /usr/local/lib/
ENV LD_PRELOAD=/usr/local/lib/libhardened_malloc.so
USER 101
EXPOSE 8080
