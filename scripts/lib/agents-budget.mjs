// 「项目指令预算」判据（纯逻辑，供门禁与用例共用）。
//
// 背景：Codex 每次会话只读 `project_doc_max_bytes`（默认 32768）字节的项目指令，
// 合并规则是「从 git 根逐级向下累加 AGENTS.md，超出部分从尾部整段丢弃且**不报错**」。
// 于是叶子包自己的约定最先被挤掉 —— 症状是 Agent 明明读了 AGENTS.md，却在那个包里
// 违反了它自己的规则，而 typecheck / 构建 / 其余门禁全绿。
//
// 2026-12-05 实测（`git show HEAD:` 取改前版本，口径与 `codex debug prompt-input` 一致）：
// 45 个含 AGENTS.md 的 cwd 里 **44 个超预算**（唯一没过的是只读根文件的仓库根自己），
// 最大的一条链 96858B 而只有 32768B 能进上下文；`ui` 是 31316 + 44928 = 76244B，
// 连 `studio/AGENTS.md` 自己（68862B）都装不下。
//
// 判据（可机械检查）：
//   1. 每个「含 AGENTS.md 的目录」算一个 cwd，沿它所属的 git 根逐级累加；
//   2. 合并体积 > budget 即红，并报出是哪些文件、超出多少字节；
//   3. 余量 < minHeadroom 也红 —— 防止「刚好卡线」，下次改一个词就又超了。
//
// studio 是独立 git 子仓（`.git` + 宿主里的 gitlink），在它里面**不**叠加宿主根文件；
// 这与 Codex 的实测行为一致，所以根由调用方显式传入，不靠猜。
//
// 这份实现住在 studio 里，因为 **studio 是唯一能单独检出的半边**（与
// `studio/scripts/lib/package-manager.mjs` 同一条理由，见 `studio/AGENTS.md`）：
// 45 个含 AGENTS.md 的 cwd 里有 40 个在 studio 内，只让宿主门禁守等于让单独检出的
// studio 完全失守。宿主 `scripts/lib/agents-budget.mjs` 只是 `export *` 转发。
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const DEFAULT_BUDGET = 32768
export const MIN_HEADROOM = 512
export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'output',
  'artifacts',
  '.cache',
  '.pack',
  'generated',
  'coverage'
])

/** 收集 root 下所有含 AGENTS.md 的目录（含 root 自己），跳过依赖与构建产物。 */
export function collectAgentDirs(root, out = []) {
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return out
  }
  if (entries.some((e) => e.isFile() && e.name === 'AGENTS.md')) out.push(root)
  for (const entry of entries) {
    if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue
    collectAgentDirs(join(root, entry.name), out)
  }
  return out
}

/**
 * 一个 cwd 的合并链：从它所属的 git 根逐级向下到它自己，只保留真实存在的文件。
 * `cwd` 不在 root 之下时返回空数组（调用方负责过滤）。
 */
export function chainOf(root, cwd) {
  const rel = relative(root, cwd)
  if (rel !== '' && (rel === '..' || rel.startsWith('..' + sep))) return []
  const dirs = [root]
  if (rel !== '' && rel !== '.') {
    const parts = rel.split(sep)
    for (let i = 1; i <= parts.length; i += 1) dirs.push(join(root, ...parts.slice(0, i)))
  }
  return dirs.filter((d) => existsSync(join(d, 'AGENTS.md')))
}

const relOf = (root, p) => relative(root, p).split(sep).join('/')

/**
 * 算出每个 cwd 的合并体积与余量。`roots` 是 git 根列表（宿主根、studio 子仓根）；
 * 每个 cwd 归它所在的最深的那个根。不在任何根之下的目录跳过。
 */
export function evaluate({
  roots,
  budget = DEFAULT_BUDGET,
  minHeadroom = MIN_HEADROOM,
  scan = roots,
  labelBase = roots[0]
}) {
  const rows = []
  for (const scanRoot of scan) {
    for (const cwd of collectAgentDirs(scanRoot)) {
      const root = roots.filter((r) => cwd === r || cwd.startsWith(r + sep)).sort((a, b) => b.length - a.length)[0]
      if (!root) continue
      const chain = chainOf(root, cwd)
      const files = chain.map((d) => ({
        file: relOf(root, join(d, 'AGENTS.md')),
        bytes: statSync(join(d, 'AGENTS.md')).size
      }))
      const total = files.reduce((sum, f) => sum + f.bytes, 0)
      // 展示用路径一律相对宿主仓库根：`root` 若是 studio 子仓就显示 `studio`，
      // 否则空串与 `.` 无法区分「宿主根」和「studio 根」。
      rows.push({
        cwd: relOf(labelBase, cwd) || '.',
        root: relOf(labelBase, root) || '.',
        total,
        headroom: budget - total,
        files
      })
    }
  }
  rows.sort((a, b) => b.total - a.total || a.cwd.localeCompare(b.cwd))
  return {
    budget,
    minHeadroom,
    rows,
    over: rows.filter((r) => r.total > budget),
    tight: rows.filter((r) => r.total <= budget && r.headroom < minHeadroom)
  }
}
