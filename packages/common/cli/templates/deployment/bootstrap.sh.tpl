#!/usr/bin/env bash
# {{APPLICATION_ID}} 宿主初始化（一次性，幂等）：建运行目录、安装 .env（0600）与 .app.env（0600）。
# 之后每次发布只走 scripts/deploy.sh。真正的实现在 studio/scripts/deploy/bootstrap.sh。
set -Eeuo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd -- "$script_dir/.." && pwd -P)"
engine="$repo_root/studio/scripts/deploy/bootstrap.sh"
[[ -f "$engine" ]] || { echo "studio 初始化引擎缺失（studio 子模块没检出？）：$engine" >&2; exit 2; }

export APP_ID="{{APPLICATION_ID}}"
export APP_RUNTIME="${APP_RUNTIME:-{{APP_RUNTIME}}}"
export DEPLOY_DIR="${DEPLOY_DIR:-/root/DockerCompose/{{APPLICATION_ID}}}"
exec bash "$engine" "$@"
