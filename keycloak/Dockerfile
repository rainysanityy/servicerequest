# Gehärtetes, vorgebautes Keycloak-Image ("optimized") -> erlaubt read-only rootfs
ARG KEYCLOAK_VERSION=26.4
# quay.io (Standard) oder docker.io/keycloak/keycloak, falls quay.io gesperrt ist
ARG KEYCLOAK_IMAGE=quay.io/keycloak/keycloak
ARG HM_BUILDER=docker.io/library/gcc:15

FROM ${KEYCLOAK_IMAGE}:${KEYCLOAK_VERSION} AS builder
ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_METRICS_ENABLED=true \
    KC_HTTP_RELATIVE_PATH=/auth \
    KC_FEATURES_DISABLED=impersonation,kerberos
WORKDIR /opt/keycloak
RUN /opt/keycloak/bin/kc.sh build

# hardened_malloc (GrapheneOS) für die JVM: Quelle aus fedora-hardening/files/hardened_malloc (Build-Kontext
# „hardened_malloc“), Bau im offiziellen gcc-Image. Ohne C++-Teil, weil das UBI-micro-Image kein libstdc++ hat.
FROM ${HM_BUILDER} AS hardened-malloc
COPY --from=hardened_malloc . /src
RUN make -C /src -s -j"$(nproc)" CONFIG_NATIVE=false CONFIG_CXX_ALLOCATOR=false VARIANT=default \
 && install -D -m 0755 /src/out/libhardened_malloc.so /out/libhardened_malloc.so

FROM ${KEYCLOAK_IMAGE}:${KEYCLOAK_VERSION}
COPY --from=builder /opt/keycloak/ /opt/keycloak/
# Material-3-Login-Theme des Portals (Realm-Einstellung loginTheme=itportal)
COPY --chown=1000:0 themes/itportal /opt/keycloak/themes/itportal
# Heap-Härtung für alle Prozesse im Container (Prüfung: verify.sh → „hardened_malloc: Container“)
# (fehlt die Bibliothek, weil die Paketquelle nicht erreichbar war, ignoriert der Lader LD_PRELOAD)
COPY --from=hardened-malloc /out/ /usr/local/lib/
ENV LD_PRELOAD=/usr/local/lib/libhardened_malloc.so
USER 1000
EXPOSE 8080 9000
# Startskript: liest Passwörter aus /run/secrets (*_FILE) und ruft dann kc.sh auf
COPY srp-start.sh /opt/keycloak/bin/srp-start.sh
ENTRYPOINT ["/opt/keycloak/bin/srp-start.sh"]
