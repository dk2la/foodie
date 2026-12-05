# Import worker Lambda container image (ADR 0067; tools from ADR 0052 and 0059): the worker's
# SQS handler plus yt-dlp and ffmpeg, on the AWS Lambda Node 24 base image (x86_64). Build
# context is the repository root:
#   docker build -f apps/worker/Dockerfile --build-arg GIT_COMMIT=$(git rev-parse HEAD) .

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# Keep only the worker and the workspace packages it depends on.
FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.13 prune @foodie/worker --docker

# The worker is plain JavaScript plus prebuilt glibc x64 binaries, so building on Debian and
# running on Amazon Linux 2023 works.
FROM base AS build
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# turbo prune does not copy shared root files
COPY tsconfig.base.json ./
RUN pnpm turbo run build --filter=@foodie/worker...
# /out holds package.json ("type": "module", so Lambda loads dist/*.js as ES modules), dist/
# and the production node_modules.
RUN pnpm deploy --filter=@foodie/worker --prod /out \
  && node -e 'process.exit(require("/out/package.json").type === "module" ? 0 : 1)' \
  && test -f /out/dist/lambda.js

# yt-dlp's standalone Linux build, checked against the release's checksums. Platforms change
# often and yt-dlp follows quickly, so every image takes the latest release unless pinned.
FROM node:24-slim AS yt-dlp
ARG YT_DLP_VERSION=latest
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
  if [ "$YT_DLP_VERSION" = latest ]; then base=https://github.com/yt-dlp/yt-dlp/releases/latest/download; \
  else base="https://github.com/yt-dlp/yt-dlp/releases/download/$YT_DLP_VERSION"; fi; \
  curl -fsSL -o /yt-dlp "$base/yt-dlp_linux"; \
  curl -fsSL "$base/SHA2-256SUMS" | awk '$2 == "yt-dlp_linux" { print $1 "  /yt-dlp" }' > /yt-dlp.sha256; \
  test -s /yt-dlp.sha256; \
  sha256sum -c /yt-dlp.sha256; \
  chmod 755 /yt-dlp

# Static ffmpeg (with libmp3lame): subtitle conversion, and the audio of videos without text as
# mono mp3 (ADR 0059). Pinned by digest, so the bytes are the ones checked here.
FROM mwader/static-ffmpeg:9.1@sha256:dd09509d8c2152bfa601c8c20e3dd166bde906d37951b9f7e8bbd922267f5ac9 AS ffmpeg

FROM public.ecr.aws/lambda/nodejs:24
COPY --from=ffmpeg /ffmpeg /usr/local/bin/ffmpeg
COPY --from=yt-dlp /yt-dlp /usr/local/bin/yt-dlp
ARG GIT_COMMIT=unknown
ENV NODE_ENV=production
ENV GIT_COMMIT=$GIT_COMMIT
# Only /tmp is writable on Lambda: yt-dlp's cache, its unpacked standalone build and the
# downloads all go there.
ENV HOME=/tmp
ENV TMPDIR=/tmp
ENV XDG_CACHE_HOME=/tmp/.cache
ENV XDG_CONFIG_HOME=/tmp/.config
COPY --from=build /out ${LAMBDA_TASK_ROOT}/
CMD ["dist/lambda.handler"]
