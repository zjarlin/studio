#!/usr/bin/env bash
# 通用宿主初始化（幂等）：建运行目录与 0600 的 env 文件。
# 平台套件里只有这一份实现；应用仓库的 scripts/bootstrap.sh 只是薄封装。
#
# 运行态由 APP_RUNTIME 决定（与 deploy.sh 一致）：
#   compose（默认）—— <运行目录>/{backend,web}/releases + .env（部署参数）+ .app.env（容器环境）
#   systemd        —— <运行目录>/releases 与 <WEB_STATE_DIR>/releases；.env 归宿主单元使用，
#                     部署参数单独写 deploy.env，避免两套变量混在一个文件里。
set -Eeuo pipefail
umask 022

log()  { printf '[bootstrap] %s\n' "$*"; }
fail() { printf '[bootstrap] %s\n' "$*" >&2; exit 2; }

engine_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
: "${APP_ID:?APP_ID is required}"
runtime_root="${DEPLOY_DIR:-/root/DockerCompose/${APP_ID}}"
[[ "$EUID" -eq 0 ]] || fail '请以 root 运行'

runtime_mode="${APP_RUNTIME:-compose}"
case "$runtime_mode" in
    compose) mkdir -p "$runtime_root"/{backend/releases,web/releases,logs} ;;
    systemd) mkdir -p "$runtime_root/releases" "${WEB_STATE_DIR:-${runtime_root}/web}/releases" "$runtime_root/logs" ;;
    *) fail "APP_RUNTIME 只能是 compose 或 systemd：${runtime_mode}" ;;
esac

# systemd 运行态下 <运行目录>/.env 是应用自己的进程环境，部署参数另存 deploy.env。
if [[ "$runtime_mode" = systemd ]]; then
    deploy_env_file="${DEPLOY_ENV_FILE:-${runtime_root}/deploy.env}"
    app_env_file="${APP_ENV_FILE:-${runtime_root}/.env}"
else
    deploy_env_file="${DEPLOY_ENV_FILE:-${runtime_root}/.env}"
    app_env_file="${runtime_root}/.app.env"
fi
if [[ ! -f "$deploy_env_file" ]]; then
    TMP="${deploy_env_file}.tmp.$$"
    sed -e "s/{{APPLICATION_ID}}/${APP_ID}/g" \
        -e "s/{{APP_RUNTIME}}/${runtime_mode}/g" \
        -e "s/{{APP_PORT}}/${APP_PORT:-48080}/g" \
        -e "s/{{WEB_PORT}}/${WEB_PORT:-48200}/g" \
        -e "s#{{DEPLOY_DIR}}#${runtime_root}#g" \
        -e "s#{{APP_ENV_FILE}}#${app_env_file}#g" \
        -e "s#{{DEPLOY_ENV_FILE}}#${deploy_env_file}#g" \
        "${engine_dir}/templates/.env.example.tpl" >"$TMP"
    chmod 600 "$TMP"
    mv -f "$TMP" "$deploy_env_file"
    log "已生成 ${deploy_env_file}（0600），请按实际值填写后再发布"
else
    log "保留既有 ${deploy_env_file}"
fi

# systemd 运行态下 .env 是应用进程环境，由应用自己维护；只在 compose 模式生成 .app.env。
if [[ "$runtime_mode" = compose ]]; then
    if [[ ! -f "${runtime_root}/.app.env" ]]; then
        TMP="${runtime_root}/.app.env.tmp.$$"
        sed -e "s/{{APPLICATION_ID_DB}}/${APP_ID_DB:-${APP_ID//-/_}}/g" \
            -e "s/{{APPLICATION_ID}}/${APP_ID}/g" \
            -e "s/{{APP_PORT}}/${APP_PORT:-48080}/g" \
            -e "s/{{APPLICATION_PROFILE}}/${APP_PROFILE:-prod}/g" \
            -e "s/{{ADMIN_PASSWORD_HASH}}/${ADMIN_PASSWORD_HASH:-}/g" \
            "${engine_dir}/templates/.app.env.tpl" >"$TMP"
        chmod 600 "$TMP"
        mv -f "$TMP" "${runtime_root}/.app.env"
        log "已生成 ${runtime_root}/.app.env（0600），请填写数据库口令、JWT_SECRET 与管理员摘要"
    else
        log "保留既有 ${runtime_root}/.app.env"
    fi
    # 初始身份用占位值：首次发布时 deploy.sh 会按现役链接重渲染。
    # 直接装引擎原文会让未解析的 ${BACKEND_RELEASE:?...} 留在运行目录，`docker compose config` 立刻报错。
    python3 - "${engine_dir}/docker-compose.yml" "${runtime_root}/docker-compose.yml" <<'PY'
import sys
source, target = sys.argv[1:3]
text = open(source, encoding="utf-8").read()
text = text.replace("${BACKEND_RELEASE:?BACKEND_RELEASE is required}", "unreleased")
text = text.replace("${WEB_CONFIG_HASH:-unmanaged}", "unmanaged")
open(target, "w", encoding="utf-8").write(text)
PY
    chmod 644 "${runtime_root}/docker-compose.yml"
fi

log "运行目录就绪：${runtime_root}（${runtime_mode}）"
log "接下来：填写部署参数与应用环境，然后在仓库根执行 bash scripts/deploy.sh both"
