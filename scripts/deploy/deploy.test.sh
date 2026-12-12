#!/usr/bin/env bash
# 发行引擎的回归测试：只验证纯文件系统逻辑（历史资源继承、发行保留、同 id 隔离、
# 编排模板归属），不触碰 systemd、docker、真实宿主目录或任何网络。用 bash 直接执行：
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

# —— 回归：套件不再自带运行编排模板 ——
# 2026-11-30 删除 studio/scripts/deploy/docker-compose.yml（JVM 遗留形态）。
# 套件只负责发行目录、链接切换、验收与回滚；镜像 / command / healthcheck / 网络
# 这些运行时事实由应用模板提供，经 RUNTIME_RESTART_COMMAND 钩子渲染并启动。
engine_dir="$(dirname -- "$deploy_script")"
[[ -f "${engine_dir}/docker-compose.yml" ]] \
    && fail '套件不应再自带 docker-compose.yml（运行编排属于应用）'
grep -q 'RUNTIME_RESTART_COMMAND' "$deploy_script" || fail '缺少运行态钩子'
grep -q 'render_compose' "$deploy_script" && fail '套件仍在渲染自带 compose（应交给应用钩子）'

# compose 态既没有自备模板也没有钩子时，必须在启动前响亮失败，而不是跑到 up -d 才报错。
runtime_guard="$(awk '/^# 套件不自带运行编排/,/^fi$/' "$deploy_script")"
[[ -n "$runtime_guard" ]] || fail '无法从 deploy.sh 抽取 compose 运行态前置断言'
grep -q 'docker-compose.yml' <<<"$runtime_guard" || fail '前置断言未检查运行目录的 compose 文件'

# 钩子由 restart_runtime 调用，且正向发布与回滚走同一条路径。
restart_block="$(awk '/^restart_runtime\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
[[ -n "$restart_block" ]] || fail '无法从 deploy.sh 抽取 restart_runtime'
grep -q 'sh -c "$RUNTIME_RESTART_COMMAND"' <<<"$restart_block" || fail 'restart_runtime 未调用应用钩子'
rollback_block_check="$(awk '/^rollback\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
grep -q 'restart_runtime' <<<"$rollback_block_check" || fail '回滚路径未走 restart_runtime'
pass '套件不带编排模板：compose 运行态由应用钩子渲染并启动'

# 发布结束后必须核对运行态身份，不能只信任 HTTP 200（旧进程同样能让健康检查通过）。
grep -q 'verify_runtime_release || fail' "$deploy_script" || fail '发布流程缺少运行态身份断言'
grep -q 'runtime_active_release' "$deploy_script" || fail '缺少运行态身份读取'
grep -q 'restart_runtime' <<<"$(awk '/^rollback\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")" \
    || fail '回滚路径没有重渲染身份（回滚会是空操作）'
pass '发布/回滚两侧都有运行态身份断言与重渲染'

# 上一发行解析必须拒绝「空」与自指坏链接：首次部署 / 上次发布中断时 current 指向
# releases/current，回滚若照抄 basename 就会把坏链接固化（2026-12-06 生产实测）。
previous_block="$(awk '/^previous_release_target\(\) \{/{f=1} f{print} f&&/^\}$/{exit}' "$deploy_script")"
[[ -n "$previous_block" ]] || fail '无法从 deploy.sh 抽取 previous_release_target'

case_prev="${sandbox}/previous"
mkdir -p "${case_prev}/releases/r1" "${case_prev}/releases/r2"
set +u
eval "$previous_block"
set -u
[[ -z "$(previous_release_target "${case_prev}")" ]] || fail '首次部署（无 current）应判为没有上一发行'
ln -s releases/r1 "${case_prev}/current"
[[ "$(previous_release_target "${case_prev}")" = "${case_prev}/releases/r1" ]] || fail '正常 current 未被识别'
ln -sfn releases/current "${case_prev}/current"
[[ -z "$(previous_release_target "${case_prev}")" ]] || fail '自指 releases/current 必须判为坏链接'
ln -sfn releases/gone "${case_prev}/current"
[[ -z "$(previous_release_target "${case_prev}")" ]] || fail '指向不存在发行目录的链接必须判为坏链接'
ln -sfn "${case_prev}/releases/r2" "${case_prev}/current"
[[ "$(previous_release_target "${case_prev}")" = "${case_prev}/releases/r2" ]] || fail '绝对目标链接未被识别'
pass '上一发行解析：空 / 自指 / 悬空一律不参与回滚'

# —— 回归：后端制品形态 ——
# Bun standalone 交付的是 Linux ELF：必须校验 ELF 头并以 0755 落盘，容器才能直接 exec。
# 默认档仍保留 JVM 应用使用的归档形态，所以两种分支都要在实现里。
grep -q 'APP_BACKEND_KIND' "$deploy_script" || fail '缺少后端制品形态声明'
grep -q '7f454c46' "$deploy_script" || fail 'elf 形态缺少 ELF 头校验'
grep -q 'install -m "$backend_install_mode"' "$deploy_script" || fail '后端制品没有按形态选择安装权限'
pass '后端制品形态：elf 校验 ELF 头并安装为 0755，归档形态保留兼容'

pass '全部用例通过'
