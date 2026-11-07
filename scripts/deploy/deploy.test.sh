#!/usr/bin/env bash
# 发行引擎的回归测试：只验证纯文件系统逻辑（历史资源继承、发行保留、同 id 隔离），
# 不触碰 systemd、docker、真实宿主目录或任何网络。用 bash 直接执行：
#   bash studio/scripts/deploy/deploy.test.sh
set -Eeuo pipefail

fail() { printf '[deploy.test] 失败：%s\n' "$*" >&2; exit 1; }
pass() { printf '[deploy.test] 通过：%s\n' "$*"; }

engine_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
deploy_script="${engine_dir}/deploy.sh"
[[ -f "$deploy_script" ]] || fail "找不到 deploy.sh：${deploy_script}"

sandbox="$(mktemp -d)"
trap 'rm -rf -- "$sandbox"' EXIT
log() { :; }
release_keep=3
release_id=newrev

inherit_block="$(awk '/# 继承上一发行的内容寻址资源/{f=1} f{print} f&&/^        fi$/{exit}' "$deploy_script")"
[[ -n "$inherit_block" ]] || fail '无法从 deploy.sh 抽取历史资源继承片段'
grep -q 'cp -aln' <<<"$inherit_block" || fail '未使用 cp -aln 继承历史资源'
grep -q 'cp -an' <<<"$inherit_block" || fail '回退分支未使用 no-clobber 拷贝'

prune_block="$(awk '/^prune_releases\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
[[ -n "$prune_block" ]] || fail '无法从 deploy.sh 抽取 prune_releases'

assets_block="$(awk '/^prune_stale_assets\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
[[ -n "$assets_block" ]] || fail '无法从 deploy.sh 抽取 prune_stale_assets'

case_one="${sandbox}/inherit"
mkdir -p "${case_one}/web/releases/old/assets" "${case_one}/web/releases/new/assets"
for index in $(seq 1 200); do : >"${case_one}/web/releases/old/assets/chunk-${index}.js"; done
chmod 600 "${case_one}/web/releases/old/assets/chunk-1.js"
ln -s releases/old "${case_one}/web/current"
echo NEW >"${case_one}/web/releases/new/assets/chunk-1.js"
echo NEWONLY >"${case_one}/web/releases/new/assets/fresh.js"

web_state_root="${case_one}/web"
web_release="${case_one}/web/releases/new"
set +u
eval "$inherit_block"
set -u
[[ "$(cat "${web_release}/assets/chunk-1.js")" = 'NEW' ]] || fail '本次新产物被历史资源覆盖'
[[ -f "${web_release}/assets/chunk-200.js" ]] || fail '历史资源未被继承'
[[ "$(stat -c '%a' "${case_one}/web/releases/old/assets/chunk-1.js")" = '600' ]] || fail '旧发行 inode 权限被改写'
[[ "$(stat -c '%h' "${web_release}/assets/chunk-200.js")" -ge 2 ]] || fail '历史资源不是硬链接'
pass '历史资源继承：新产物优先、历史补齐、旧 inode 不变、硬链接生效'

case_two="${sandbox}/retention"
mkdir -p "${case_two}/releases"
for index in $(seq 1 25); do
    mkdir -p "${case_two}/releases/rev${index}"
    : >"${case_two}/releases/rev${index}/index.html"
    touch -d "2026-10-01 00:$(printf '%02d' "$index"):00" "${case_two}/releases/rev${index}"
done
ln -s releases/rev25 "${case_two}/current"
release_keep=20
set +u
eval "$prune_block"
set -u
prune_releases "$case_two" "releases/rev25"
remaining="$(ls -1 "${case_two}/releases" | wc -l)"
[[ "$remaining" -eq 20 ]] || fail "保留数量错误：期望 20，实际 ${remaining}"
[[ -e "${case_two}/releases/rev25/index.html" ]] || fail '现役 current 被清理'
[[ ! -e "${case_two}/releases/rev1" ]] || fail '最旧发行未被清理'
release_keep=0
prune_releases "$case_two" "releases/rev25"
[[ "$(ls -1 "${case_two}/releases" | wc -l)" -eq 20 ]] || fail 'release_keep=0 时不应清理'
pass '发行保留：保留最新 N 个，现役与本次发行不动，0 表示不清理'

# —— 回归：内容寻址资源按天老化 ——
# 继承只增不减，若没有老化，一次发布的硬链接与旧发行清理成本会随发布次数线性增长
# （2026-11-07 线上实测 current/assets 已达 28.5 万文件 / 3.8G，清理旧发行耗时 37 秒）。
case_four="${sandbox}/assets-retention"
mkdir -p "${case_four}/web/current/assets"
for index in $(seq 1 40); do : >"${case_four}/web/current/assets/chunk-${index}.js"; done
touch -d "$(date -d '-40 days' +%Y-%m-%d) 00:00:00" "${case_four}/web/current/assets/chunk-1.js" \
    "${case_four}/web/current/assets/chunk-2.js"
web_state_root="${case_four}/web"
set +u
eval "$assets_block"
set -u
asset_retention_days=14
prune_stale_assets "${web_state_root}/current/assets"
[[ ! -e "${case_four}/web/current/assets/chunk-1.js" ]] || fail '超过保留期的资源未被老化'
[[ -e "${case_four}/web/current/assets/chunk-40.js" ]] || fail '未超期的资源被误删'
[[ "$(ls -1 "${case_four}/web/current/assets" | wc -l)" -eq 38 ]] || fail '老化后保留数量错误'
asset_retention_days=0
: >"${case_four}/web/current/assets/chunk-old.js"
touch -d "$(date -d '-90 days' +%Y-%m-%d) 00:00:00" "${case_four}/web/current/assets/chunk-old.js"
prune_stale_assets "${web_state_root}/current/assets"
[[ -e "${case_four}/web/current/assets/chunk-old.js" ]] || fail 'asset_retention_days=0 时不应老化'
pass '资源老化：按天清理过期 chunk，0 表示不清理'

# —— 回归：compose 服务定义必须携带「现役发行身份」——
# 绑定挂载源是 backend/current 符号链接，Docker 建容器时即解析成 inode；切链接不重建容器，
# 发行目录文件又是原地重写（inode 不变）。服务定义不变 => `docker compose up -d` 判 no-op，
# 新 JAR 永远不生效（2026-10-30 实际踩到：三次发布全报成功、运行态一直是最初的容器）。
case_three="${sandbox}/identity"
mkdir -p "${case_three}/backend/releases/aaaa" "${case_three}/runtime"
engine_compose="$(dirname -- "$deploy_script")/docker-compose.yml"
grep -q 'code-studio.backend-release' "$engine_compose" || fail '引擎 compose 缺少发行身份 label'
grep -q 'BACKEND_RELEASE' "$engine_compose" || fail '引擎 compose 未参数化发行身份'

render_block="$(awk '/^render_compose\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
[[ -n "$render_block" ]] || fail '无法从 deploy.sh 抽取 render_compose'

backend_root="${case_three}/backend"
compose_file="${case_three}/runtime/docker-compose.yml"
engine_dir="$(dirname -- "$deploy_script")"
nginx_mode=unmanaged
rendered_nginx="${case_three}/runtime/nginx.conf"
runtime_mode=compose
ln -s releases/aaaa "${backend_root}/current"
set +u
eval "$render_block"
set -u
render_compose
grep -q 'code-studio.backend-release: aaaa' "$compose_file" || fail '发行身份没有写进服务定义'
grep -qF '${BACKEND_RELEASE' "$compose_file" && fail '占位符未被替换'
# 身份随现役链接变化而变化，否则重建触发器还是死的。
mkdir -p "${backend_root}/releases/bbbb"
ln -sfn releases/bbbb "${backend_root}/current"
render_compose
grep -q 'code-studio.backend-release: bbbb' "$compose_file" || fail '切链接后发行身份未刷新'
pass 'compose 服务定义携带现役发行身份，且随链接变化刷新'

# 发布结束后必须核对运行态身份，不能只信任 HTTP 200（旧进程同样能让健康检查通过）。
grep -q 'verify_runtime_release || fail' "$deploy_script" || fail '发布流程缺少运行态身份断言'
grep -q 'runtime_active_release' "$deploy_script" || fail '缺少运行态身份读取'
grep -q 'render_compose' <<<"$(awk '/^rollback\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")" \
    || fail '回滚路径没有重渲染身份（回滚会是空操作）'
pass '发布/回滚两侧都有运行态身份断言与重渲染'

pass '全部用例通过'
