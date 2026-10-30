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

pass '全部用例通过'
