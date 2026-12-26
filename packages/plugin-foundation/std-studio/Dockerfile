# 构建上下文是 Studio 仓库根（std-studio 只是其中一个包）：
#   docker build -f packages/plugin-foundation/std-studio/Dockerfile -t std-studio:local .
FROM oven/bun:1.4.5 AS build
# 底座构建标识：--build-arg STD_BUILD_COMMIT=$(git rev-parse --short HEAD) 传入，
# 同时作为前端 define 与后端 /api/about 的数据源，保证两侧一致。
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/studio
COPY package.json bun.lock bunfig.toml ./
COPY patches patches
COPY packages packages
RUN bun install --frozen-lockfile --ignore-scripts
RUN cd packages/plugin-foundation/std-studio && bun --bun run build

FROM oven/bun:1.4.5-slim
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/studio
COPY package.json bun.lock bunfig.toml ./
COPY patches patches
COPY packages packages
ENV HOME=/app/home
RUN bun install --production --filter std-studio --frozen-lockfile --ignore-scripts \
  && mkdir -p /app/home/.local/share/std-studio \
  && echo 'std-studio:x:1000:1000:std-studio:/app/home:/usr/sbin/nologin' >> /etc/passwd \
  && echo 'std-studio:x:1000:' >> /etc/group \
  && chown -R 1000:1000 /app/home
ENV XDG_DATA_HOME=/app/home/.local/share
COPY packages/plugin-foundation/std-studio/backend packages/plugin-foundation/std-studio/backend
COPY packages/plugin-foundation/std-studio/shared packages/plugin-foundation/std-studio/shared
COPY --from=build /src/studio/packages/plugin-foundation/std-studio/dist packages/plugin-foundation/std-studio/dist
USER 1000:1000
EXPOSE 3000
CMD ["bun", "packages/plugin-foundation/std-studio/backend/server.ts"]
