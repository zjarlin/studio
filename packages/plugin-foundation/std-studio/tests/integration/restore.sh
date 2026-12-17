#!/usr/bin/env bash
set -euo pipefail
if [[ ($# != 3 && $# != 5) || ! $1 =~ ^sha256:[a-f0-9]{64}$ || ! -f $2 || ! $3 =~ ^[a-f0-9]{64}$ ]]; then
  printf '用法：bash tests/integration/restore.sh 本地镜像ID SQLite快照文件 备份SHA256 [升级制品 制品SHA256]\n' >&2
  exit 2
fi
probe=$(<"$(dirname "$0")/restore.mjs")
upgrade=()
if [[ $# == 5 ]]; then
  artifact=$(realpath "$4")
  if [[ ! -f $artifact || $artifact == *,* || ! $5 =~ ^[a-f0-9]{64}$ ]]; then
    printf '请指定有效的升级制品和 SHA-256 摘要\n' >&2
    exit 2
  fi
  upgrade=(--mount "type=bind,src=$artifact,dst=/upgrade.stdplug,readonly" -e "UPGRADE_SHA=$5")
fi
# 仅限本地演练，容器不挂载宿主目录，也不继承部署凭据。
exec docker run --rm -i --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --tmpfs /tmp:size=1g --log-driver none \
  "${upgrade[@]}" -e "SNAPSHOT_SHA=$3" --entrypoint bun "$1" --no-install -e "$probe" < "$2"
