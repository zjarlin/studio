#!/usr/bin/env bash
# 通用发行引擎：把一个应用的后端制品与前端 dist 落成 releases/<release-id>，
# 切相对链接、重建运行态、做健康/登录配置/首页三段验收，失败自动回滚。
#
# 只有这一份实现：应用仓库的 scripts/deploy.sh 只是薄封装，不再各写一遍。
# 所有取值来自运行目录 .env（唯一默认值来源），本文件不写死应用名、端口与宿主路径。
#
# 本引擎**不带任何运行编排模板**：镜像、command、healthcheck、网络这些属于应用的运行时事实，
# 由应用自己的 compose 模板提供（经 RUNTIME_RESTART_COMMAND 钩子渲染并启动）。
# 套件在这里只做发行目录、链接切换、三段验收与回滚。
#
# 用法：
#   ARTIFACT=<artifact> FRONTEND_ARTIFACT=<dist> REVISION=<rev> bash studio/scripts/deploy/deploy.sh backend|frontend|both
#
# 运行态由 .env 的 APP_RUNTIME 决定：
#   compose（默认）—— 重建运行目录的 docker-compose.yml 并 `docker compose up -d`。
#                     没有 RUNTIME_RESTART_COMMAND 时，运行目录必须已经有一份可用的
#                     docker-compose.yml（由应用自己的 bootstrap/模板渲染），本引擎只负责
#                     `up -d`；提供钩子时由钩子负责把模板渲染成它。
#   systemd        —— `systemctl restart $APP_SERVICE`（应用由宿主单元托管）
# 静态站点由 .env 的 NGINX_MODE 决定：
#   managed（默认）—— 渲染套件的 nginx.conf 到运行目录，随 compose 的 web 容器加载
#   external      —— 站点配置由应用自己维护（例如独立 nginx 容器挂载固定路径），本引擎不动它
set -Eeuo pipefail
umask 022

log()  { printf '[deploy] %s\n' "$*"; }
fail() { printf '[deploy] %s\n' "$*" >&2; exit 1; }

role="${1:-both}"
case "$role" in
    backend|frontend|both) ;;
    *) fail "用法：deploy.sh backend|frontend|both" ;;
esac

runtime_root="${DEPLOY_DIR:-/root/DockerCompose/${APP_ID:-}}"
[[ -n "${DEPLOY_DIR:-}" || -n "${APP_ID:-}" ]] || fail '缺少 DEPLOY_DIR 或 APP_ID'
revision="${REVISION:-${APPLICATION_REVISION:-}}"
[[ -n "$revision" ]] || fail '缺少发行 revision：请设置 REVISION'
[[ "$revision" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || fail "revision 只能包含字母、数字、点、下划线和短横线：${revision}"
[[ "$EUID" -eq 0 ]] || fail '请以 root 运行（TeamCity 侧通过 sudo 包装调用）'

# 部署参数文件：默认 <运行目录>/.env。宿主已用 <运行目录>/.env 作为应用 EnvironmentFile 时
# （例如 systemd 单元），用 DEPLOY_ENV_FILE 指到独立的 deploy.env，别把两套变量混在一个文件。
env_file="${DEPLOY_ENV_FILE:-${runtime_root}/.env}"
[[ -f "$env_file" && ! -L "$env_file" ]] || fail "运行期环境文件不存在或不是普通文件：${env_file}"
[[ "$(stat -c '%a' "$env_file")" = '600' ]] || fail "运行期环境文件权限必须是 0600：${env_file}"

set -a
# shellcheck disable=SC1090
. "$env_file"
set +a

: "${APP_ID:?APP_ID is required in .env}"
: "${APP_PORT:?APP_PORT is required in .env}"
: "${APP_ENV_FILE:?APP_ENV_FILE is required in .env}"

runtime_mode="${APP_RUNTIME:-compose}"
case "$runtime_mode" in
    compose|systemd) ;;
    *) fail "APP_RUNTIME 只能是 compose 或 systemd：${runtime_mode}" ;;
esac
nginx_mode="${NGINX_MODE:-managed}"
case "$nginx_mode" in
    managed|external) ;;
    *) fail "NGINX_MODE 只能是 managed 或 external：${nginx_mode}" ;;
esac
# 套件不自带运行编排：compose 态要么已有渲染好的 docker-compose.yml，
# 要么由应用通过 RUNTIME_RESTART_COMMAND 提供「渲染 + 启动」钩子。
if [[ "$runtime_mode" = compose && -z "${RUNTIME_RESTART_COMMAND:-}" ]] \
    && [[ ! -f "${runtime_root}/docker-compose.yml" ]]; then
    fail "compose 运行态缺少 ${runtime_root}/docker-compose.yml：请由应用侧渲染该文件，或用 RUNTIME_RESTART_COMMAND 提供渲染+启动钩子"
fi
if [[ "$runtime_mode" = systemd ]]; then
    : "${APP_SERVICE:?APP_SERVICE is required when APP_RUNTIME=systemd}"
fi
# 站点模板只渲染 nginx.conf；承载它的 web 容器镜像（WEB_IMAGE）属于应用编排，
# 套件不读取也不校验 —— 这里出现镜像名就等于又给运行编排加了一处第二事实源。
if [[ "$nginx_mode" = managed ]]; then
    : "${WEB_LISTEN:?WEB_LISTEN is required in .env}"
    : "${BACKEND_UPSTREAM:?BACKEND_UPSTREAM is required in .env}"
fi
: "${WEB_PORT:?WEB_PORT is required in .env}"

api_prefix="${API_PREFIX:-/admin-api}"
app_env_file="$APP_ENV_FILE"
[[ -f "$app_env_file" ]] || fail "应用环境文件不存在：$app_env_file"

# 后端制品形态由应用声明，套件只按声明的形态校验与落盘：
#   jar（默认，兼容仍在用 JVM 的应用）—— 带 Main-Class 的可执行归档，安装名 application.jar
#   elf（Bun standalone）—— Linux ELF，安装名 backend，0755，容器直接 exec
backend_kind="${APP_BACKEND_KIND:-jar}"
case "$backend_kind" in
    jar|elf) ;;
    *) fail "APP_BACKEND_KIND 只能是 jar 或 elf：${backend_kind}" ;;
esac
default_backend_file='application.jar'
[[ "$backend_kind" = elf ]] && default_backend_file='backend'
backend_file="${APP_BACKEND_FILE:-$default_backend_file}"
[[ "$backend_file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] \
    || fail "APP_BACKEND_FILE 只能包含字母、数字、点、下划线和短横线：${backend_file}"

# 应用启动即要求这些变量；缺了会立刻抛异常，而健康检查要等满 150 次才判失败。
missing=()
for name in DB_JDBC_URL DB_USERNAME DB_PASSWORD JWT_SECRET ADMIN_PASSWORD_HASH PORT; do
    grep -qE "^${name}=.+" "$app_env_file" || missing+=("$name")
done
(( ${#missing[@]} == 0 )) || fail "应用环境文件缺少必需变量：${missing[*]}（$app_env_file）"
for name in DB_JDBC_URL DB_USERNAME DB_PASSWORD JWT_SECRET PORT; do
    [[ -n "$(sed -n "s/^${name}=//p" "$app_env_file" | head -n 1)" ]] || fail "${name} 为空"
done

engine_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="${DEPLOY_REPO_ROOT:-$(cd -- "$engine_dir/../../.." && pwd -P)}"

# 发行目录布局随运行态不同：
#   compose  —— <运行目录>/backend/releases 与 <运行目录>/web/releases
#   systemd  —— <运行目录>/releases（宿主单元直接吃后端制品链接）与 <WEB_ROOT>/releases
release_id="${RELEASE_ID:-$revision}"
[[ "$release_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || fail "release id 只能包含字母、数字、点、下划线和短横线：${release_id}"
if [[ "$runtime_mode" = compose ]]; then
    backend_root="${runtime_root}/backend"
    # 宿主上的发行目录（releases/current 在宿主机）。
    web_state_root="${runtime_root}/web"
    # 容器里看到的挂载根，用于渲染 nginx root。
    web_root="${WEB_ROOT:-/srv/${APP_ID}}"
else
    backend_root="${runtime_root}"
    web_state_root="${WEB_STATE_DIR:-${runtime_root}/web}"
    web_root="${WEB_ROOT:-$web_state_root}"
    backend_link="${runtime_root}/${APP_BACKEND_LINK:-$backend_file}"
fi
[[ "$web_state_root" = /* && "$web_root" = /* ]] || fail "WEB_STATE_DIR 与 WEB_ROOT 必须是绝对路径：$web_state_root / $web_root"

health_url="${HEALTH_URL:-http://127.0.0.1:${APP_PORT}/actuator/health}"
login_config_url="${LOGIN_CONFIG_URL:-http://127.0.0.1:${APP_PORT}${api_prefix}/system/captcha/config}"
frontend_url="${FRONTEND_URL:-http://127.0.0.1:${WEB_PORT:-80}/index}"
health_attempts="${HEALTH_ATTEMPTS:-150}"
health_interval="${HEALTH_INTERVAL_SECONDS:-2}"
# 回滚同样要等应用冷启动（宿主繁忙时 JVM + Flyway 实测可到 2~4 分钟）；
# 原来固定 30 次（60s）必然误报「回滚后健康未通过」，2026-10-31 构建 #22 实际踩到。
rollback_attempts="${ROLLBACK_HEALTH_ATTEMPTS:-150}"
release_keep="${RELEASE_KEEP:-3}"
# 内容寻址资源（assets/*）只增不减：每个发行都从上一发行硬链接继承全部历史 chunk，
# 于是「保留 3 个发行」限制不住它们——实测线上 current/assets 已累积到 28.5 万个文件 / 3.8G，
# 每次发布既要把它们逐个硬链接一遍，清理旧发行时还要 rm 掉几十秒。
# 旧 chunk 只对「已经打开、尚未刷新的页面」有用，按天老化即可；0 表示不清理。
asset_retention_days="${ASSET_RETENTION_DAYS:-14}"

# 发布前强制：源码 revision 必须已在远端主分支，否则回滚找不到对应源码。
if [[ "${SKIP_PUSH_CHECK:-0}" != 1 ]] && [[ -d "$repo_root/.git" ]]; then
    if git -C "$repo_root" rev-parse --verify --quiet origin/main >/dev/null; then
        if ! git -C "$repo_root" merge-base --is-ancestor "$revision" origin/main 2>/dev/null; then
            GIT_TERMINAL_PROMPT=0 timeout 30 git -C "$repo_root" fetch --quiet --no-tags origin main >/dev/null 2>&1 || true
            git -C "$repo_root" merge-base --is-ancestor "$revision" origin/main 2>/dev/null \
                || fail "源码 revision ${revision} 不在 origin/main：请先 git push origin HEAD:main（紧急例外：SKIP_PUSH_CHECK=1）"
        fi
        log "已确认源码 revision 在 origin/main：${revision}"
    else
        log '未取得 origin/main，跳过 revision 推送校验'
    fi
fi

exec 9>"${runtime_root}/.deploy.lock"
flock -n 9 || fail '本应用已有发布正在进行'

backend_release="${backend_root}/releases/${release_id}"
web_release="${web_state_root}/releases/${release_id}"
mkdir -p "${backend_root}/releases" "${web_state_root}/releases"

# 运行编排与站点配置随平台套件发布：内容变化才覆盖，配置的唯一事实源是 studio/scripts/deploy。
# 渲染而不是原样拷贝：把「现役发行身份」写进服务定义。
# 绑定挂载源是 backend/current 符号链接，Docker 在创建容器时就把它解析成具体 inode，
# 之后切链接不影响已存在的容器；而发行目录文件是原地重写（inode 不变）。
# 因此服务定义不变时 `docker compose up -d` 判定 no-op，新后端制品永远不生效。
# 后端的发行号、站点的渲染配置哈希都是服务定义的一部分，一变就真正重建容器。
if [[ "$nginx_mode" = managed ]]; then
    rendered_nginx="${runtime_root}/nginx.conf"
    python3 - "$engine_dir/nginx.conf" "$rendered_nginx" "$web_root" "$WEB_LISTEN" "$BACKEND_UPSTREAM" "$api_prefix" <<'PY'
import sys
source, target, web_root, listen, upstream, api_prefix = sys.argv[1:7]
text = open(source, encoding="utf-8").read()
for name, value in (("WEB_ROOT", web_root), ("WEB_LISTEN", listen),
                    ("BACKEND_UPSTREAM", upstream), ("API_PREFIX", api_prefix)):
    text = text.replace("${%s}" % name, value)
open(target, "w", encoding="utf-8").write(text)
PY
    chmod 644 "$rendered_nginx"
fi

# —— 组装本次发行 ——
# 同一 release id 重跑必须安全：
#   * 已是现役发行 → 制品一致才复用，不一致直接拒绝（不允许改写正在服务的文件）；
#   * 非现役残留（上次发布中断）→ 先改名隔离，再写新的，避免同一个 id 永久卡住。
reuse_release=false
is_current_release() {
    local root="$1"
    [[ -L "${root}/current" ]] || return 1
    [[ "$(basename -- "$(readlink -f -- "${root}/current")")" = "$release_id" ]]
}
artifacts_match_release() {
    local backend_dir="$backend_release" web_dir="$web_release"
    [[ -d "$backend_dir" && -d "$web_dir" ]] || return 1
    [[ -f "${backend_dir}/${backend_file}" && -f "${web_dir}/index.html" ]] || return 1
    if [[ "$role" = backend || "$role" = both ]]; then
        cmp -s -- "$ARTIFACT" "${backend_dir}/${backend_file}" || return 1
    fi
    if [[ "$role" = frontend || "$role" = both ]]; then
        cmp -s -- "${FRONTEND_ARTIFACT}/index.html" "${web_dir}/index.html" || return 1
    fi
    return 0
}
prepare_release_dir() {
    local directory="$1" root="$2"
    [[ -e "$directory" || -L "$directory" ]] || { mkdir -p "$directory"; return 0; }
    if is_current_release "$root"; then
        if artifacts_match_release; then
            reuse_release=true
            log "复用已发布的同一发行：${release_id}"
            return 0
        fi
        fail "现役发行的制品与本次构建不一致：${release_id}；请用新的 revision 发布，不要覆盖正在服务的发行"
    fi
    local stale="${directory}.stale-$(date +%Y%m%d%H%M%S)"
    log "隔离上次未完成的同名发行：${release_id} -> $(basename -- "$stale")"
    mv -- "$directory" "$stale"
    mkdir -p "$directory"
}

if [[ "$role" = backend || "$role" = both ]]; then
    : "${ARTIFACT:?ARTIFACT is required for backend deploy}"
    [[ -f "$ARTIFACT" ]] || fail "后端制品不存在：$ARTIFACT"
    if [[ "$backend_kind" = jar ]]; then
        python3 - "$ARTIFACT" <<'PY'
import sys, zipfile
archive = zipfile.ZipFile(sys.argv[1], "r", allowZip64=True)
try:
    broken = archive.testzip()
    if broken:
        raise SystemExit("archive CRC check failed: %r" % broken)
    manifest = archive.read("META-INF/MANIFEST.MF").decode("utf-8", "replace")
finally:
    archive.close()
if not any(line.startswith("Main-Class:") and line.split(":", 1)[1].strip()
           for line in manifest.splitlines()):
    raise SystemExit("Executable archive requires Main-Class in its manifest")
PY
        backend_install_mode=644
    else
        [[ "$(head -c 4 "$ARTIFACT" | od -An -tx1 | tr -d ' \n')" = '7f454c46' ]] \
            || fail "后端制品必须是 Linux ELF（Bun standalone）：$ARTIFACT"
        backend_install_mode=755
    fi
    prepare_release_dir "$backend_release" "$backend_root"
    if [[ "$reuse_release" = true ]]; then
        log "后端制品与现役发行一致，跳过复制"
    else
        install -m "$backend_install_mode" "$ARTIFACT" "${backend_release}/${backend_file}"
        printf '%s\n' "$revision" >"${backend_release}/application-revision.txt"
    fi
fi
if [[ "$role" = frontend || "$role" = both ]]; then
    : "${FRONTEND_ARTIFACT:?FRONTEND_ARTIFACT is required for frontend deploy}"
    [[ -d "$FRONTEND_ARTIFACT" ]] || fail "前端制品目录不存在：$FRONTEND_ARTIFACT"
    [[ -s "${FRONTEND_ARTIFACT}/index.html" ]] || fail '前端制品缺少 index.html'
    prepare_release_dir "$web_release" "$web_state_root"
    if [[ "$reuse_release" = true ]]; then
        log "前端制品与现役发行一致，跳过复制"
    else
        cp -R -- "${FRONTEND_ARTIFACT}/." "${web_release}/"
        chmod -R u=rwX,go=rX "$web_release"
        printf '%s\n' "$revision" >"${web_release}/application-revision.txt"
        # 继承上一发行的内容寻址资源，避免已打开页面懒加载旧 chunk 时 404。
        if [[ -d "${web_state_root}/current/assets" && -d "${web_release}/assets" ]]; then
            cp -aln -- "${web_state_root}/current/assets/." "${web_release}/assets/" 2>/dev/null \
                || cp -an -- "${web_state_root}/current/assets/." "${web_release}/assets/"
        fi
    fi
fi

# 上一发行目标只认「真实存在的 releases/<发行号>」。
# 首次部署时 current 不存在；上一次发布中断时 current 可能指向 releases/current 这种自指坏链接
# （2026-12-06 实测：首次发布失败后 rollback 用 basename 拼出 releases/current，链接自己指向自己）。
# 这两种情况都必须当成「没有上一发行」，否则回滚会把坏链接又写一遍，故障被固化下来。
previous_release_target() {
    local root="$1" resolved name
    resolved="$(readlink -f -- "${root}/current" 2>/dev/null || true)"
    [[ -n "$resolved" ]] || return 0
    name="$(basename -- "$resolved")"
    [[ "$name" != 'current' && -d "${root}/releases/${name}" ]] || return 0
    printf '%s' "$resolved"
}
previous_backend="$(previous_release_target "$backend_root")"
previous_web="$(previous_release_target "$web_state_root")"

# 链接一律用相对目标：web/ 整个挂进 nginx 容器，宿主绝对路径在容器里不存在。
# 参数必须分开声明：`local a="$1" b="${a}.x"` 在同一句里读不到刚声明的 a。
switch_link() {
    local target="$1"
    local destination="$2"
    local temporary="${destination}.next.$$"
    mkdir -p "$(dirname -- "$destination")"
    ln -sfn -- "$target" "$temporary"
    mv -Tf -- "$temporary" "$destination"
}

wait_for() {
    local attempts="${1:-$health_attempts}" attempt
    for ((attempt = 1; attempt <= attempts; attempt++)); do
        if curl --noproxy '*' -fsS --connect-timeout 2 --max-time 5 "$health_url" >/dev/null 2>&1 \
            && curl --noproxy '*' -fsS --connect-timeout 2 --max-time 8 "$login_config_url" >/dev/null 2>&1 \
            && curl --noproxy '*' -fsS --connect-timeout 2 --max-time 5 "$frontend_url" 2>/dev/null | cmp -s - "${web_state_root}/current/index.html"; then
            return 0
        fi
        (( attempt < attempts )) && sleep "$health_interval"
    done
    return 1
}

# 候选发行起不来时把容器日志带进构建输出：容器会被回滚重建，日志不留就再也没法定位。
dump_runtime_logs() {
    local container="${APP_CONTAINER_NAME:-}"
    [[ -n "$container" ]] || return 0
    log "候选发行健康检查未通过，打印 ${container} 最近日志："
    docker logs --tail "${RUNTIME_LOG_TAIL:-200}" "$container" 2>&1 |
        sed 's/^/[runtime] /' || true
}

# —— 端上实测：运行态真的切到本次发行了吗 ——
# 健康/首页三段验收只看接口能否通过，旧进程同样能让它们通过（2026-10-30 实际踩到：
# compose 绑定挂载源是 current 符号链接，切链接不重建容器，新后端制品永远不生效但发布报成功）。
# 因此发布结束前必须直接核对运行态身份，而不是只信任 HTTP 200。
runtime_active_release() {
    local container="${APP_CONTAINER_NAME:-}"
    [[ -n "$container" ]] || return 1
    docker inspect --format '{{index .Config.Labels "code-studio.backend-release"}}' "$container" 2>/dev/null
}
verify_runtime_release() {
    local active
    case "$role" in
        backend|both) ;;
        *) return 0 ;;
    esac
    if [[ "$runtime_mode" = systemd ]]; then
        # systemd 由单元重新 exec：核对现役后端制品链接指向本次发行即可。
        [[ "$(basename -- "$(readlink -f -- "$backend_link" 2>/dev/null)")" = "$backend_file" ]] || return 1
        [[ "$(basename -- "$(dirname -- "$(readlink -f -- "$backend_link" 2>/dev/null)")")" = "$release_id" ]]
        return
    fi
    active="$(runtime_active_release)" || return 1
    [[ "$active" = "$release_id" ]]
}

# 应用运行态：compose 重建容器，systemd 重启宿主单元。
# RUNTIME_RESTART_COMMAND 是应用「渲染编排模板 + 启动」的唯一钩子：套件不带编排模板，
# 所以 compose 态通常由它负责把应用模板渲染进运行目录再 `docker compose up -d`
# （water-treatment 的 scripts/deploy-runtime.sh 就是这种形态）。
# 子进程必须关闭发布锁的 fd 9：否则长期存活的进程会继承锁，下一次发布被判「已有发布正在进行」。
restart_runtime() {
    if [[ -n "${RUNTIME_RESTART_COMMAND:-}" ]]; then
        sh -c "$RUNTIME_RESTART_COMMAND" 9>&-
    elif [[ "$runtime_mode" = systemd ]]; then
        systemctl restart "$APP_SERVICE" 9>&-
    else
        docker compose -f "${runtime_root}/docker-compose.yml" up -d --remove-orphans 9>&-
    fi
}

rollback() {
    local status=$?
    trap - EXIT INT TERM
    set +e
    if [[ $status -ne 0 ]]; then
        log '发布失败，恢复上一发行'
        if [[ -n "$previous_web" && ( "$role" = frontend || "$role" = both ) ]]; then
            switch_link "releases/$(basename -- "$previous_web")" "${web_state_root}/current"
        fi
        if [[ -n "$previous_backend" && ( "$role" = backend || "$role" = both ) ]]; then
            switch_link "releases/$(basename -- "$previous_backend")" "${backend_root}/current"
            if [[ "$runtime_mode" = systemd ]]; then
                switch_link "releases/$(basename -- "$previous_backend")/${backend_file}" "$backend_link"
            fi
        fi
        # 回滚同样走 restart_runtime：发行身份由钩子在启动前按当前 current 链接重新渲染，
        # 否则 compose 判 no-op，回滚不生效。
        restart_runtime >/dev/null 2>&1 || true
        wait_for "$rollback_attempts" || log '回滚后健康未通过，请检查运行日志'
    fi
    exit "$status"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "$role" = frontend || "$role" = both ]]; then
    switch_link "releases/${release_id}" "${web_state_root}/current"
fi
if [[ "$role" = backend || "$role" = both ]]; then
    switch_link "releases/${release_id}" "${backend_root}/current"
    # systemd 单元从固定文件名加载后端制品；链接同样用相对目标。
    if [[ "$runtime_mode" = systemd ]]; then
        switch_link "releases/${release_id}/${backend_file}" "$backend_link"
    fi
fi

# 链接切完之后再重建运行态：compose 只有在服务定义（含发行身份）变化时才重建容器，
# 而身份由 restart_runtime 的钩子按切好的 current 链接渲染。
restart_runtime
if ! wait_for; then
    dump_runtime_logs
    fail '候选发行未通过健康、登录配置或前端首页验收'
fi
verify_runtime_release || fail "运行态没有切到本次发行：容器仍是 $(runtime_active_release 2>/dev/null || echo unknown)"

log "发布完成：${APP_ID} ${release_id}（${role}，${runtime_mode}/${nginx_mode}）"

# 清理历史发行只保留最近 N 个；现役发行与本次发行永不删除，清理失败不影响发布结论。
# 独立成函数便于回归测试直接抽取（studio/scripts/deploy/deploy.test.sh）。
prune_releases() {
    local root="$1"
    local current_target="$2"
    local current_id count entry
    [[ "$release_keep" =~ ^[0-9]+$ ]] || { log "发行保留数量不是非负整数，跳过清理：${release_keep}"; return 0; }
    (( release_keep > 0 )) || return 0
    current_id="${current_target##*/}"
    count=0
    while IFS= read -r entry; do
        [[ -n "$entry" ]] || continue
        count=$((count + 1))
        (( count <= release_keep )) && continue
        [[ "$entry" = "$current_id" || "$entry" = "$release_id" ]] && continue
        rm -rf -- "${root}/releases/${entry}" && log "清理历史发行（${root##*/}）：${entry}"
    done < <(ls -1t -- "${root}/releases" 2>/dev/null)
}

# 老化内容寻址资源：现役发行里超过保留期的 chunk 对已打开页面已无意义，
# 留着只会让下一次发布多继承、多清理一遍。只动 current 下的 assets，
# 不动任何 releases/<id> 目录，历史发行自身的文件保持完整（硬链接计数各自持有）。
# 独立成函数便于回归测试直接抽取。
prune_stale_assets() {
    local assets_dir="$1"
    [[ -d "$assets_dir" ]] || return 0
    [[ "$asset_retention_days" =~ ^[0-9]+$ ]] || { log "资源保留天数不是非负整数，跳过老化：${asset_retention_days}"; return 0; }
    (( asset_retention_days > 0 )) || return 0
    local removed
    # 先 print 再 delete：顺序反过来时 find 在已删除的路径上打印会依赖实现的容错行为。
    removed="$(find "$assets_dir" -type f -mtime "+${asset_retention_days}" -print -delete 2>/dev/null | wc -l)" || removed=0
    (( removed > 0 )) && log "老化内容寻址资源：删除 ${removed} 个超过 ${asset_retention_days} 天的文件（${assets_dir}）"
    return 0
}

if [[ -L "${backend_root}/current" ]]; then
    prune_releases "$backend_root" "$(readlink -- "${backend_root}/current")"
fi
if [[ -L "${web_state_root}/current" ]]; then
    prune_releases "$web_state_root" "$(readlink -- "${web_state_root}/current")"
fi

# 老化放在两条 prune 之后：先按发行数清理，再按天清理，避免刚被 rm 的发行里的 inode 计数干扰。
if [[ -L "${web_state_root}/current" ]]; then
    prune_stale_assets "${web_state_root}/current/assets"
fi
