FROM emscripten/emsdk:latest AS builder

ARG CHIAKI_REF=70669b47a16376768001db229e3e8c3baf3e5238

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

RUN chmod +x scripts/build-wasm.sh \
    && ./scripts/build-wasm.sh

FROM node:22-bookworm-slim

ARG CHIAKI_REF

LABEL org.opencontainers.image.title="Chiaki-NG Web Docker"
LABEL org.opencontainers.image.description="Unofficial Docker packaging for Chiaki-NG Web"
LABEL org.opencontainers.image.source="https://github.com/voidnet-stack/chiaki-ng-web-docker"
LABEL org.opencontainers.image.licenses="AGPL-3.0"
LABEL io.voidnet.chiaki.upstream.revision="${CHIAKI_REF}"

WORKDIR /app

COPY --from=builder /app/build-wasm/wasm ./build-wasm/wasm
COPY --from=builder /app/wasm/www ./wasm/www
COPY --from=builder /app/wasm/proxy ./wasm/proxy

COPY --from=builder /app/LICENSE /licenses/LICENSE
COPY --from=builder /app/COPYING /licenses/COPYING
COPY --from=builder /app/LICENSES /licenses/upstream

ENV NODE_ENV=production
ENV CHIAKI_WASM_PORT=8080
ENV CHIAKI_WASM_BIND=0.0.0.0
ENV CHIAKI_WASM_LAN_HTTPS=false
ENV CHIAKI_DB_DIR=/data

RUN mkdir -p /data

EXPOSE 8080

CMD ["node", "wasm/proxy/server.mjs"]