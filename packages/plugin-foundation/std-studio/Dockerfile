# 构建上下文是 plugin-foundation 仓库根（std-studio 目录只是其中一个包）：
#   docker build -f std-studio/Dockerfile -t std-studio:local .
FROM oven/bun:1.4.5 AS build
# 底座构建标识：--build-arg STD_BUILD_COMMIT=$(git rev-parse --short HEAD) 传入，
# 同时作为前端 define 与后端 /api/about 的数据源，保证两侧一致。
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/plugin-foundation
COPY package.json bun.lock bunfig.toml ./
COPY std-plugin-sdk std-plugin-sdk
COPY std-studio std-studio
COPY studio/packages studio/packages
RUN bun install --frozen-lockfile --ignore-scripts
COPY std-studio/frontend std-studio/frontend
COPY std-studio/shared std-studio/shared
COPY std-studio/vite.config.ts std-studio/vite.vue-runtime.config.ts std-studio/
RUN cd std-studio && bun --bun run build

FROM oven/bun:1.4.5-slim
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/plugin-foundation
COPY package.json bun.lock bunfig.toml ./
COPY std-plugin-sdk std-plugin-sdk
COPY std-studio std-studio
COPY studio/packages studio/packages
ENV HOME=/app/home
RUN bun install --production --filter std-studio --frozen-lockfile --ignore-scripts \
  && mkdir -p /app/home/.local/share/std-studio \
  && echo 'std-studio:x:1000:1000:std-studio:/app/home:/usr/sbin/nologin' >> /etc/passwd \
  && echo 'std-studio:x:1000:' >> /etc/group \
  && chown -R 1000:1000 /app/home
ENV XDG_DATA_HOME=/app/home/.local/share
COPY std-studio/backend std-studio/backend
COPY std-studio/shared std-studio/shared
COPY --from=build /src/plugin-foundation/std-studio/dist std-studio/dist
USER 1000:1000
EXPOSE 3000
CMD ["bun", "std-studio/backend/server.ts"]
