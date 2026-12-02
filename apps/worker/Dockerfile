# Import worker container (ADR 0052): the worker app plus yt-dlp and ffmpeg. Build context is
# the repository root:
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

FROM base AS build
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# turbo prune does not copy shared root files
COPY tsconfig.base.json ./
RUN pnpm turbo run build --filter=@foodie/worker...
RUN pnpm deploy --filter=@foodie/worker --prod /out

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

FROM node:24-slim
# ffmpeg: subtitle conversion, and the audio of videos without text as mono mp3 (ADR 0053).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=yt-dlp /yt-dlp /usr/local/bin/yt-dlp
ARG GIT_COMMIT=unknown
ENV NODE_ENV=production
ENV GIT_COMMIT=$GIT_COMMIT
ENV PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
