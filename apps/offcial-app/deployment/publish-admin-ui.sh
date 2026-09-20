#!/bin/sh
set -eu

artifact=${APPLICATION_ADMIN_ARTIFACT:?缺少官网管理端制品目录}
revision=${APPLICATION_REVISION:?缺少发布版本}
deploy_root=${APPLICATION_DEPLOY_DIR:-/opt/studio-official}
web_root=${APPLICATION_WEB_ROOT:-${deploy_root}/web}
current_link=${web_root}/current

case "${revision}" in
    '' | *[!A-Za-z0-9._-]*)
        echo "发布版本格式不合法: ${revision}" >&2
        exit 2
        ;;
esac

if [ ! -f "${artifact}/index.html" ]; then
    echo "官网管理端制品缺少 index.html: ${artifact}" >&2
    exit 2
fi
if ! grep -q '/admin/assets/' "${artifact}/index.html"; then
    echo "官网管理端制品没有使用 /admin/ 静态资源前缀。" >&2
    exit 2
fi
if [ ! -L "${current_link}" ]; then
    echo "公开官网 current 必须是符号链接: ${current_link}" >&2
    exit 2
fi

public_current=$(readlink -f "${current_link}")
if [ ! -f "${public_current}/index.html" ]; then
    echo "公开官网 current 缺少 index.html: ${public_current}" >&2
    exit 2
fi

release_name=${revision}-admin
release_dir=${web_root}/releases/${release_name}
staging_dir=${web_root}/releases/.${release_name}.staging
next_link=${web_root}/current.next.$$

if [ -e "${release_dir}" ] || [ -e "${staging_dir}" ]; then
    echo "发布目录已经存在: ${release_dir}" >&2
    exit 2
fi

mkdir -p "${web_root}/releases"
mkdir "${staging_dir}"

# 新版本继承公开官网文件，但不复制上一版管理端。
(
    cd "${public_current}"
    tar --exclude='./admin' -cf - .
) | (
    cd "${staging_dir}"
    tar -xf -
)

mkdir "${staging_dir}/admin"
cp -a "${artifact}/." "${staging_dir}/admin/"
test -f "${staging_dir}/index.html"
test -f "${staging_dir}/admin/index.html"

mv "${staging_dir}" "${release_dir}"
ln -s "releases/${release_name}" "${next_link}"
if ! mv -Tf "${next_link}" "${current_link}" 2>/dev/null; then
    mv -fh "${next_link}" "${current_link}"
fi

printf '公开官网保持不变，管理端已发布: %s -> %s\n' "${current_link}" "${release_dir}"
