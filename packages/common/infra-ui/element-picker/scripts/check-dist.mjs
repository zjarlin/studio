// 校验仓库里跟踪的 `dist/` 与 `src/` 同源。
//
// 为什么要这条检查：这个包是**唯一**跟踪 `dist/` 的包（`.gitignore` 给它开了例外），
// 因为按包名引 `@zjarlin/element-picker/vite` 的消费方走 `exports` → `dist/`
// （原消费方 admin-shell 模板已随脚手架 CLI 于 2026-11-14 删除，宿主主仓仍以
// `file:` 依赖声明本包）。代价是「改了 src 忘了重建」会静默发生：类型检查、单元测试
// 全绿，只有真正用到 `dist/` 的消费方才会拿到新旧混杂的产物。
//
// 做法：把构建输出写到临时目录，再与仓库 `dist/` 逐文件比字节。不碰工作区，
// 所以可以在 CI 里跑，也可以在 `bun run check` 里跑。
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const trackedDist = path.join(packageRoot, 'dist')
const tempRoot = mkdtempSync(path.join(tmpdir(), 'element-picker-dist-'))

/** 递归收集目录下的相对路径，用于两侧对齐。 */
const walk = (root, prefix = '') => {
  const out = []
  for (const entry of readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const rel = path.join(prefix, entry.name)
    if (entry.isDirectory()) {
      out.push(...walk(root, rel))
      continue
    }
    out.push(rel)
  }
  return out
}

const fail = (message) => {
  console.error(`[element-picker] dist/ 与 src/ 不一致：${message}`)
  console.error('[element-picker] 修复：bun run build，然后把 dist/ 一并提交')
  process.exit(1)
}

try {
  execFileSync(process.execPath, [path.join(packageRoot, 'scripts', 'build.mjs'), tempRoot], {
    cwd: packageRoot,
    stdio: 'inherit',
  })

  const expected = walk(tempRoot).sort()
  const actual = walk(trackedDist).sort()

  const missing = expected.filter((rel) => !actual.includes(rel))
  const extra = actual.filter((rel) => !expected.includes(rel))
  if (missing.length > 0) fail(`dist/ 缺少 ${missing.join('、')}`)
  if (extra.length > 0) fail(`dist/ 多出 ${extra.join('、')}（源头已不产出？）`)

  for (const rel of expected) {
    const trackedPath = path.join(trackedDist, rel)
    const rebuilt = readFileSync(path.join(tempRoot, rel))
    const tracked = readFileSync(trackedPath)
    if (rebuilt.equals(tracked)) {
      continue
    }
    // 只报大小：整份 .js 打出来没有可读性。
    fail(`${rel} 内容不同（仓库 ${statSync(trackedPath).size} 字节，重建 ${rebuilt.length} 字节）`)
  }

  console.log(`[element-picker] dist/ 与 src/ 一致（${expected.length} 个文件）`)
} finally {
  rmSync(tempRoot, { recursive: true, force: true })
}
