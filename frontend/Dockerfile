# -------- Stage 1: Build --------------------------------------------------
FROM docker.io/library/node:22-alpine AS build
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
COPY package.json package-lock.json* ./
# Paketquelle: Standard npmjs über HTTPS. Erlaubt der Proxy nur HTTP, setzt prod-setup.sh
# http://registry.npmjs.org/ – die Integrität sichern die SHA-512-Hashes aus package-lock.json.
# Ebenso möglich: interner Spiegel (Nexus/Artifactory).
ARG NPM_REGISTRY=https://registry.npmjs.org/
# Proxy mit TLS-Inspektion: CA-Bündel des Hosts als Build-Secret (BUILD_CA_BUNDLE), landet nicht im Image
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    if [ -f package-lock.json ]; then npm ci --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; else npm install --ignore-scripts --no-audit --registry="$NPM_REGISTRY"; fi
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN npm run build

# -------- Stage 2: Runtime (nginx unprivileged, UID 101) ------------------
FROM docker.io/nginxinc/nginx-unprivileged:1.27-alpine
LABEL org.opencontainers.image.title="srp-frontend" org.opencontainers.image.version="1.1.0"
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
