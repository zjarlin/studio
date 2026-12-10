#!/usr/bin/env bash
# 把本目录打成一个 .vsix 并装进当前用户的 VS Code（本机 / 每台开发机各跑一次）。
#
# 为什么要它：浏览器一次点击只能拉起**一次** vscode:// 协议；VS Code 自带的
# vscode://file/<文件>:行:列 只会把文件塞进窗口，不会把工程设成工作区根。
# 这个扩展接管 vscode://zjarlin.zj-opener/open?... ，一次动作完成「开工程 + 跳行」。
set -euo pipefail
cd "$(dirname "$0")"

CLI="${VSCODE_CLI:-code}"
if ! command -v "$CLI" >/dev/null 2>&1; then
  echo "找不到 VS Code 命令行 '$CLI'。在 VS Code 里执行 “Shell Command: Install 'code' command in PATH”，或用 VSCODE_CLI=/path/to/code 重跑。" >&2
  exit 1
fi

VERSION="$(node -p "require('./package.json').version")"
VSIX="zj-opener-${VERSION}.vsix"
rm -f ./*.vsix
# 本仓唯一包管理器是 bun（宿主根 `bun install`）；`bun x` 与 `npx --yes` 等价，
# 但不需要机器上另有一套 npm。vsce 会装到 bun 的全局缓存，不写本目录的 node_modules。
bun x @vscode/vsce package --no-dependencies --allow-missing-repository --out "$VSIX" >/dev/null
"$CLI" --install-extension "$VSIX" --force
echo "已安装：$PWD/$VSIX"
echo "Remote-SSH 场景请在**本地** VS Code 安装（${CLI} --install-extension 默认装本地）；扩展声明了 extensionKind:[ui]。"
