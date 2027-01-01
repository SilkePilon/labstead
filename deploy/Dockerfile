ARG IMAGES=public.ecr.aws/docker/library
ARG NODE_IMAGE=node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ARG ALPINE_IMAGE=alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

FROM --platform=$BUILDPLATFORM ${IMAGES}/${NODE_IMAGE} AS build
WORKDIR /src
ENV CI=1 NEXT_TELEMETRY_DISABLED=1
COPY package.json ./
RUN npm install --global --no-audit --no-fund "$(node -p 'require("./package.json").packageManager')"
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=labstead-pnpm,target=/pnpm pnpm config set --global store-dir /pnpm && pnpm fetch
COPY . .
RUN --mount=type=cache,id=labstead-pnpm,target=/pnpm pnpm install --offline --frozen-lockfile
ARG SOURCE_DATE_EPOCH
RUN pnpm run build --no-types --out /out

FROM ${IMAGES}/${NODE_IMAGE} AS node
FROM ${IMAGES}/${ALPINE_IMAGE} AS base

FROM --platform=$BUILDPLATFORM ${IMAGES}/${ALPINE_IMAGE} AS system
ARG TARGETARCH
COPY --from=base / /system/
RUN case "$TARGETARCH" in amd64) arch=x86_64 ;; arm64) arch=aarch64 ;; *) echo "No image for $TARGETARCH" >&2; exit 1 ;; esac \
  && apk add --root /system --arch "$arch" --no-cache --no-scripts ca-certificates-bundle git libatomic libstdc++ setpriv tzdata \
  && mkdir -p /system/app /system/data \
  && chown 1000:1000 /system/data \
  && rm -rf /system/var/cache/apk/* /system/var/log/* /system/lib/apk/db/scripts.tar*
COPY --from=node /usr/local/bin/node /system/usr/local/bin/node
COPY --chmod=755 deploy/entrypoint.sh /system/usr/local/bin/labstead

FROM scratch
COPY --from=system /system/ /
COPY --from=build /out/ /app/
ARG VERSION=0.0.0
ARG REVISION=unknown
LABEL org.opencontainers.image.title="Labstead" \
  org.opencontainers.image.description="One site to see and control a whole homelab" \
  org.opencontainers.image.source="https://github.com/SilkePilon/labstead" \
  org.opencontainers.image.documentation="https://github.com/SilkePilon/labstead/tree/main/deploy" \
  org.opencontainers.image.licenses="MIT" \
  org.opencontainers.image.version="$VERSION" \
  org.opencontainers.image.revision="$REVISION"
ENV PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  NODE_ENV=production \
  LABSTEAD_DATA=/data
WORKDIR /app
EXPOSE 7456
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 CMD ["labstead", "health"]
ENTRYPOINT ["labstead"]
CMD ["start"]
