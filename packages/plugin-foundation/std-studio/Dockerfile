# 需要额外的构建上下文：
#   --build-context studio-packages=../..
FROM oven/bun:1.4.5 AS build
# 底座构建标识：--build-arg STD_BUILD_COMMIT=$(git rev-parse --short HEAD) 传入，
# 同时作为前端 define 与后端 /api/about 的数据源，保证两侧一致。
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/studio/packages/plugin-foundation/std-studio
COPY package.json bun.lock ./
COPY --from=studio-packages . /src/studio/packages
RUN bun install --frozen-lockfile --ignore-scripts
COPY frontend frontend
COPY shared shared
COPY vite.config.ts vite.vue-runtime.config.ts ./
RUN bun --bun run build

FROM oven/bun:1.4.5-slim
ARG STD_BUILD_COMMIT=
ARG STD_BUILD_TIME=
ENV STD_BUILD_COMMIT=$STD_BUILD_COMMIT \
    STD_BUILD_TIME=$STD_BUILD_TIME
WORKDIR /src/studio/packages/plugin-foundation/std-studio
COPY package.json bun.lock ./
COPY --from=studio-packages . /src/studio/packages
ENV HOME=/home/std-studio
RUN bun install --production --filter std-studio --frozen-lockfile --ignore-scripts \
  && mkdir -p /home/std-studio/.local/share/std-studio \
  && echo 'std-studio:x:1000:1000:std-studio:/home/std-studio:/usr/sbin/nologin' >> /etc/passwd \
  && echo 'std-studio:x:1000:' >> /etc/group \
  && chown -R 1000:1000 /home/std-studio
ENV XDG_DATA_HOME=/home/std-studio/.local/share
COPY backend backend
COPY shared shared
COPY --from=build /src/studio/packages/plugin-foundation/std-studio/dist dist
USER 1000:1000
EXPOSE 3000
CMD ["bun", "backend/server.ts"]
