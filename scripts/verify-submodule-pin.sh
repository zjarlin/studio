#!/usr/bin/env bash
# 应用仓库门禁：`studio` 子模块固定到的提交必须已推送到共享远端。
#
# 事故背景（2026-11-11）：父仓 main 的 `studio` gitlink 指向 98a68443，而该提交在
# 远端的任何分支上都不存在。CI 在全新 agent 上 `git submodule update --init` 会直接失败，
# 或者更糟——拿上一轮遗留的工作树继续构建，产出与源码不一致的包。
# 推送顺序因此有硬要求：先推 studio，再推父仓的 gitlink。
#
# 用法（应用仓库根）：bash studio/scripts/verify-submodule-pin.sh
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd -- "$root"

if [ ! -e studio/.git ]; then
  echo "[submodule-pin] 跳过：$root 下没有 studio 子模块" >&2
  exit 0
fi

pin="$(git rev-parse "HEAD:studio")"
if ! git -C studio cat-file -e "${pin}^{commit}" 2>/dev/null; then
  echo "[submodule-pin] 失败：$root 的 gitlink $pin 在本地 studio 仓库中不存在" >&2
  exit 1
fi

# 该提交是否被任意远端引用（分支或标签）可达。
if git -C studio for-each-ref --contains "$pin" --count=1 refs/remotes refs/tags 2>/dev/null | grep -q .; then
  echo "[submodule-pin] 通过：studio $pin 已在远端可达"
  exit 0
fi

echo "[submodule-pin] 失败：studio $pin 还没有推到共享远端。" >&2
echo "[submodule-pin] 先 'git -C studio push origin HEAD:main'（或对应分支），再推送父仓的 gitlink。" >&2
exit 1
