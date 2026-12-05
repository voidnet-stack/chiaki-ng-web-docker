ARG CHIAKI_REF=70669b47a16376768001db229e3e8c3baf3e5238

FROM emscripten/emsdk:latest AS builder

ARG CHIAKI_REF

RUN apt-get update && apt-get install -y \
    git \
    cmake \
    ninja-build \
    python3 \
    python3-venv \
    curl \
    unzip \
    protobuf-compiler \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN git clone \
    https://github.com/CSystem77/Chiaki-NG-Web.git . \
    && git checkout "${CHIAKI_REF}" \
    && git submodule update --init --recursive

# Review the patch against this exact revision before changing CHIAKI_REF.
COPY patches/ /packaging/patches/
RUN test "$(git rev-parse HEAD)" = "70669b47a16376768001db229e3e8c3baf3e5238" \
    && git apply --check --whitespace=error-all /packaging/patches/0001-direct-lan-allowlist.patch \
    && git apply --whitespace=error-all /packaging/patches/0001-direct-lan-allowlist.patch

RUN chmod +x scripts/build-wasm.sh \
    && ./scripts/build-wasm.sh

# Package corresponding source and build instructions
COPY Dockerfile LICENSE NOTICE.md README.md compose.yml .env.example .gitattributes .dockerignore /packaging/
COPY scripts/ /packaging/scripts/
COPY tests/ /packaging/tests/
COPY docs/ /packaging/docs/
COPY .github/ /packaging/.github/

RUN printf '%s\n' "${CHIAKI_REF}" > /packaging/UPSTREAM_REVISION \
    && tar \
        --exclude='.git' \
        -czf /tmp/chiaki-source.tar.gz \
        -C / app packaging

FROM node:22-bookworm-slim

ARG CHIAKI_REF

LABEL org.opencontainers.image.title="Chiaki-NG Web Docker"
LABEL org.opencontainers.image.description="Unofficial Docker packaging for Chiaki-NG Web"
LABEL org.opencontainers.image.source="https://github.com/voidnet-stack/chiaki-ng-web-docker"
LABEL org.opencontainers.image.licenses="AGPL-3.0"
LABEL io.voidnet.chiaki.upstream.revision="${CHIAKI_REF}"

WORKDIR /app

# Application files
COPY --from=builder /app/build-wasm/wasm ./build-wasm/wasm
COPY --from=builder /app/wasm/www ./wasm/www
COPY --from=builder /app/wasm/proxy ./wasm/proxy

# Upstream licences
COPY --from=builder /app/LICENSE /licenses/LICENSE
COPY --from=builder /app/COPYING /licenses/COPYING
COPY --from=builder /app/LICENSES /licenses/upstream

# Packaging attribution and corresponding source
COPY NOTICE.md /licenses/NOTICE.md
COPY --from=builder /tmp/chiaki-source.tar.gz \
    /usr/share/chiaki/source.tar.gz

ENV NODE_ENV=production
ENV CHIAKI_WASM_PORT=8080
ENV CHIAKI_WASM_BIND=0.0.0.0
ENV CHIAKI_WASM_LAN_HTTPS=false
ENV CHIAKI_DB_DIR=/data

RUN mkdir -p /data

EXPOSE 8080

CMD ["node", "wasm/proxy/server.mjs"]
