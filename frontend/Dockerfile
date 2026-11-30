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

# -------- Stage 2: Runtime (nginx unprivileged, UID 101) ------------------
FROM docker.io/nginxinc/nginx-unprivileged:1.27-alpine
LABEL org.opencontainers.image.title="srp-frontend" org.opencontainers.image.version="1.1.0"
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
