# API container. Build context is the repository root:
#   docker build -f apps/api/Dockerfile --build-arg GIT_COMMIT=$(git rev-parse HEAD) .

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# Keep only the API and the workspace packages it depends on.
FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.13 prune @foodie/api --docker

FROM base AS build
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# turbo prune does not copy shared root files
COPY tsconfig.base.json ./
RUN pnpm turbo run build --filter=@foodie/api...
RUN pnpm deploy --filter=@foodie/api --prod /out

FROM node:24-slim
ARG GIT_COMMIT=unknown
ENV NODE_ENV=production
ENV GIT_COMMIT=$GIT_COMMIT
ENV PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
