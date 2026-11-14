#!/usr/bin/env bash
# /usr/local/sbin/{{APPLICATION_ID}}-deploy —— 宿主发布入口，只允许 TeamCity agent 通过 sudo 调用。
# 用途：agent 用户读不到 /root/DockerCompose（0700）与 0600 的运行时机密，
# 因此把「校验参数 + 以 root 执行仓库发布脚本」收敛到这里。
#
# 安装（root）：
#   install -m 755 host-deploy.sh /usr/local/sbin/{{APPLICATION_ID}}-deploy
#   echo 'teamcity-agent ALL=(root) NOPASSWD: /usr/local/sbin/{{APPLICATION_ID}}-deploy *' \
#     > /etc/sudoers.d/{{APPLICATION_ID}}-deploy && chmod 440 /etc/sudoers.d/{{APPLICATION_ID}}-deploy
#
# 用法：
#   {{APPLICATION_ID}}-deploy backend  <repo-checkout-dir> <artifact-jar> <revision> [profile]
#   {{APPLICATION_ID}}-deploy frontend <repo-checkout-dir> <dist-dir>     <revision> [profile]
set -euo pipefail

role="${1:?usage: {{APPLICATION_ID}}-deploy <backend|frontend> <repo> <artifact> <revision> [profile]}"
repo="${2:?repo checkout dir is required}"
artifact="${3:?artifact is required}"
revision="${4:?revision is required}"
profile="${5:-dev}"

[[ "${revision}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || { echo "invalid revision: ${revision}" >&2; exit 2; }
case "${role}" in backend|frontend) ;; *) echo "unknown role: ${role}" >&2; exit 2 ;; esac
case "${profile}" in dev|prod) ;; *) echo "unknown profile: ${profile}" >&2; exit 2 ;; esac

# 只接受该仓库自己的检出目录，避免任意路径被 root 执行。
# 判据是仓库内容而不是目录名：本地工作区、不同 agent 的检出目录名都不一样，
# 用 `application-<app>-*` 匹配会把合法调用挡掉（2026-10-30 实际踩到）。
[ -d "${repo}" ] || { echo "repo checkout dir not found: ${repo}" >&2; exit 2; }
[ -f "${repo}/scripts/deploy.sh" ] || { echo "missing ${repo}/scripts/deploy.sh" >&2; exit 2; }
[ -f "${repo}/project.yaml" ] || { echo "not a Studio workspace (missing project.yaml): ${repo}" >&2; exit 2; }
token="{{APPLICATION_ID}}"
if [ -f "${repo}/scripts/host-deploy.sh" ]; then
  token="$(sed -n 's/^export APP_ID="\(.*\)"/\1/p' "${repo}/scripts/host-deploy.sh" | head -n 1)"
fi
[ "${token}" = "{{APPLICATION_ID}}" ] || {
  echo "repo belongs to another application (${token:-unknown}): ${repo}" >&2
  exit 2
}

runtime="/root/DockerCompose/{{APPLICATION_ID}}"
if [ "${profile}" = prod ]; then
  runtime="${runtime}-prod"
fi

case "${role}" in
  backend)
    [ -f "${artifact}" ] || { echo "artifact not found: ${artifact}" >&2; exit 2; }
    case "${artifact}" in *.jar) ;; *) echo "backend artifact must be a .jar: ${artifact}" >&2; exit 2 ;; esac
    export ARTIFACT="${artifact}"
    ;;
  frontend)
    [ -d "${artifact}" ] || { echo "frontend dist not found: ${artifact}" >&2; exit 2; }
    [ -s "${artifact}/index.html" ] || { echo "frontend dist has no index.html: ${artifact}" >&2; exit 2; }
    export FRONTEND_ARTIFACT="${artifact}"
    ;;
esac

export APP_ID="{{APPLICATION_ID}}"
export DEPLOY_DIR="${runtime}"
export REVISION="${revision}"
export APP_PROFILE="${profile}"

cd "${repo}"
exec bash scripts/deploy.sh "${role}"
