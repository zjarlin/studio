# 构建上下文是 std-aio 仓库根（std-studio 只是其中一个包）：
#   docker build -f studio/packages/plugin-foundation/std-studio/Dockerfile -t std-studio:local .
FROM oven/bun:1.4.5 AS build
# 底座构建标识：--build-arg STD_BUILD_COMMIT=$(git rev-parse --short HEAD) 传入，
# 同时作为前端 define 与后端 /api/about 的数据源，保证两侧一致。
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/app
COPY package.json bun.lock bunfig.toml ./
COPY studio/package.json studio/package.json
COPY studio/patches studio/patches
COPY studio/packages studio/packages
COPY plugins plugins
RUN bun install --frozen-lockfile --ignore-scripts
RUN cd studio/packages/plugin-foundation/std-studio && bun --bun run build

FROM oven/bun:1.4.5-slim
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/app
COPY package.json bun.lock bunfig.toml ./
COPY studio/package.json studio/package.json
COPY studio/patches studio/patches
COPY studio/packages studio/packages
ENV HOME=/home/std-studio
RUN bun install --production --filter std-studio --frozen-lockfile --ignore-scripts \
  && mkdir -p /home/std-studio/.local/share/std-studio \
  && echo 'std-studio:x:1000:1000:std-studio:/home/std-studio:/usr/sbin/nologin' >> /etc/passwd \
  && echo 'std-studio:x:1000:' >> /etc/group \
  && chown -R 1000:1000 /home/std-studio
ENV XDG_DATA_HOME=/home/std-studio/.local/share
COPY studio/packages/plugin-foundation/std-studio/backend studio/packages/plugin-foundation/std-studio/backend
COPY studio/packages/plugin-foundation/std-studio/shared studio/packages/plugin-foundation/std-studio/shared
COPY studio/packages/plugin-foundation/std-studio/package.json studio/packages/plugin-foundation/std-studio/package.json
COPY --from=build /src/app/studio/packages/plugin-foundation/std-studio/dist studio/packages/plugin-foundation/std-studio/dist
USER 1000:1000
EXPOSE 3000
CMD ["bun", "studio/packages/plugin-foundation/std-studio/backend/server.ts"]
