#!/bin/sh
# 由 code-studio main 流水线在 verify 通过后调用：构建底座镜像、更新 252 上的 Compose 部署，
# 校验 /api/about 的 commit，失败时恢复旧镜像。Docker CLI 通过挂载的 docker.sock 操作宿主 Docker。
set -eu

: "${CI_PROJECT_DIR:?缺少 CI_PROJECT_DIR}"
: "${CI_COMMIT_SHA:?缺少 CI_COMMIT_SHA}"

COMPOSE_DIR="${STD_STUDIO_COMPOSE_DIR:-/data/compose/DockerCompose/std-studio}"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.yml"
ENV_FILE="$COMPOSE_DIR/.env"
SOURCE_DIR="$CI_PROJECT_DIR/packages/plugin-foundation/std-studio"
COMPOSE_SOURCE="$SOURCE_DIR/docker-compose.yml"
# GitLab CI 的提交变量比 HEAD 可靠：runner 同时服务四个仓库，work dir 可能被别的项目复用。
SHORT_SHA="$(printf '%s' "${CI_COMMIT_SHA:?}" | cut -c1-9)"
BUILD_TIME="$(printf '%s' "${CI_COMMIT_TIMESTAMP:-$(git -C "$CI_PROJECT_DIR" log -1 --format=%cd --date=format:%Y-%m-%dT%H:%M:%S)}" | cut -c1-19)"
IMAGE="std-studio:main-$SHORT_SHA"

[ -f "$COMPOSE_FILE" ] || { echo "缺少 Compose 文件：$COMPOSE_FILE" >&2; exit 1; }
# 仓库 compose 是挂载与运行参数的唯一来源，部署时同步到部署目录。
cp "$COMPOSE_SOURCE" "$COMPOSE_FILE.tmp.$$"
chmod 644 "$COMPOSE_FILE.tmp.$$"
mv "$COMPOSE_FILE.tmp.$$" "$COMPOSE_FILE"
[ -f "$ENV_FILE" ] || { echo "缺少部署环境文件：$ENV_FILE" >&2; exit 1; }

env_value() {
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1
}

write_image() {
  value="$1"
  tmp="$ENV_FILE.tmp.$$"
  awk -v image="$value" '
    /^STUDIO_IMAGE=/ { if (!done) { print "STUDIO_IMAGE=" image; done = 1 }; next }
    { print }
    END { if (!done) print "STUDIO_IMAGE=" image }
  ' "$ENV_FILE" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

compose_up() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --wait --wait-timeout 180
}

OLD_IMAGE="$(env_value STUDIO_IMAGE)"
if [ -z "$OLD_IMAGE" ]; then
  echo "部署环境缺少 STUDIO_IMAGE" >&2
  exit 1
fi

if docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "复用已构建镜像 $IMAGE"
else
  echo "构建 $IMAGE（$CI_COMMIT_SHA）"
  DOCKER_BUILDKIT=1 docker build \
    --build-context "studio-packages=$CI_PROJECT_DIR/packages" \
    --build-arg "STD_BUILD_COMMIT=$SHORT_SHA" \
    --build-arg "STD_BUILD_TIME=$BUILD_TIME" \
    -f "$SOURCE_DIR/Dockerfile" \
    -t "$IMAGE" \
    "$SOURCE_DIR"
fi

echo "部署 $IMAGE（原镜像：$OLD_IMAGE）"
write_image "$IMAGE"
if ! compose_up; then
  echo "Compose 更新失败，回滚到 $OLD_IMAGE" >&2
  write_image "$OLD_IMAGE"
  compose_up || true
  exit 1
fi

BIND_IP="$(env_value BIND_IP)"
PORT="$(env_value PORT)"
ABOUT=""
attempt=0
while [ "$attempt" -lt 30 ]; do
  if ABOUT="$(wget -qO- --timeout=5 "http://${BIND_IP}:${PORT}/api/about" 2>/dev/null)"; then
    case "$ABOUT" in
      *'"commit":"'"$SHORT_SHA"'"'*)
        echo "更新完成：$ABOUT"
        exit 0
        ;;
    esac
  fi
  attempt=$((attempt + 1))
  sleep 1
done

echo "版本校验失败：期望 $SHORT_SHA，实际：${ABOUT:-<空>}" >&2
echo "回滚到 $OLD_IMAGE" >&2
write_image "$OLD_IMAGE"
compose_up || true
exit 1
