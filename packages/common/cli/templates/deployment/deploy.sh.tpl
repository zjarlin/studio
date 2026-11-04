#!/usr/bin/env bash
# {{APPLICATION_ID}} 发布入口：薄封装，真正的发布引擎在 studio/scripts/deploy（唯一实现）。
# TeamCity 通过宿主 /usr/local/sbin/{{APPLICATION_ID}}-deploy 以 root 调用本脚本。
#
# 用法：
#   ARTIFACT=<jar> FRONTEND_ARTIFACT=<dist> REVISION=<rev> bash scripts/deploy.sh backend|frontend|both
set -Eeuo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd -- "$script_dir/.." && pwd -P)"

engine="$repo_root/studio/scripts/deploy/deploy.sh"
[[ -f "$engine" ]] || { echo "studio 发布引擎缺失（studio 子模块没检出？）：$engine" >&2; exit 2; }

export APP_ID="{{APPLICATION_ID}}"
export APP_RUNTIME="${APP_RUNTIME:-{{APP_RUNTIME}}}"
export NGINX_MODE="${NGINX_MODE:-{{NGINX_MODE}}}"
export DEPLOY_DIR="${DEPLOY_DIR:-/root/DockerCompose/{{APPLICATION_ID}}}"
export DEPLOY_REPO_ROOT="$repo_root"
exec bash "$engine" "$@"
