# 需要额外的构建上下文：
#   --build-context studio-packages=../..
FROM oven/bun:1.4.5 AS build
WORKDIR /src/studio/packages/plugin-foundation/std-studio
COPY package.json bun.lock ./
COPY --from=studio-packages . /src/studio/packages
RUN bun install --frozen-lockfile --ignore-scripts
COPY frontend frontend
COPY shared shared
COPY vite.config.ts vite.vue-runtime.config.ts ./
RUN bun --bun run build

FROM oven/bun:1.4.5-slim
WORKDIR /src/studio/packages/plugin-foundation/std-studio
COPY package.json bun.lock ./
COPY --from=studio-packages . /src/studio/packages
RUN bun install --production --omit=peer --filter std-studio --frozen-lockfile --ignore-scripts \
  && mkdir -p data \
  && chown 1000:1000 data
COPY backend backend
COPY shared shared
COPY --from=build /src/studio/packages/plugin-foundation/std-studio/dist dist
USER 1000:1000
EXPOSE 3000
CMD ["bun", "backend/server.ts"]
