// 拦住「在宿主仓库里进 `studio/` 单独 bun install」。
//
// 为什么需要：宿主（water-treatment）里 studio 是 submodule，`studio/package.json`
// **也**有 `workspaces` 字段（studio 单独检出时它要当工作区根）。bun 判定工作区根
// 的方式是「最近的有 `workspaces` 的 package.json」，于是在 `studio/` 里 `bun install`
// 会就地又建一棵 `studio/node_modules` + `studio/bun.lock`：
//
//   - 那棵树里的 `vue` / `element-plus` 与仓库根的不是同一份实例，症状是 SSR 报
//     `Cannot convert object to primitive value`、`Cannot read properties of null (reading 'ce')`；
//   - `studio/bun.lock` 覆盖后，宿主根的 `bun.lock` 与它各自漂移，CI（根锁）与本机（子锁）
//     装出来的版本不一样，而两边都显示「安装成功」。
//
// 判定「是不是宿主仓库」用与 `studio/scripts/lib/packages.mjs` 的 `hostRootFrom` 同一口径：
// 宿主根的 `ui/` 必须是**真目录**（`realpath` 的父目录就是根），软链不算 ——
// 历史遗留的 `/tmp/ui -> 宿主/ui` 会把 `/tmp` 误判成宿主根。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const studioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const parent = path.resolve(studioRoot, '..')

/** 宿主根：`ui/` 与 `studio/` 真的长在这个目录里。 */
function hostRoot() {
  const ui = path.join(parent, 'ui')
  if (!fs.existsSync(path.join(ui, 'package.json'))) return undefined
  try {
    // 软链形式天然不满足：解链后落在别处，父目录也就不是这里。
    return fs.realpathSync(ui) === path.join(fs.realpathSync(parent), 'ui') ? parent : undefined
  } catch {
    return undefined
  }
}

const host = hostRoot()
if (host === undefined) {
  // studio 单独检出：本目录就是工作区根，正常安装。
  process.exit(0)
}

// bun 的 `preinstall` 在**写完锁文件与 node_modules 之后**才跑，所以到这一步那棵
// 第二份树已经落盘了。直接删掉会让人以为「安装成功但什么都没装」，因此这里显式
// 移到临时目录（可回捞）并说明，然后失败。
//
// `bun.lock` 分两种情形，**不能一律搬走**：它同时是 studio 单独检出形态下要提交的
// 那份锁（`zjarlin/studio` 的 CI 用 `--frozen-lockfile` 读它）。如果这次 install
// 把它改写了，正确动作是把工作区里那份改回版本库里的内容 —— 搬走等于让人一提交就
// 删掉锁文件，而 CI 会在下一次独立构建时才红。
const quarantine = path.join(os.tmpdir(), `studio-standalone-tree-${Date.now()}`)
const moved = []
const restored = []

function trackedByGit(file) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', file], { cwd: studioRoot, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function quarantineFile(name) {
  const target = path.join(studioRoot, name)
  if (!fs.existsSync(target)) return
  fs.mkdirSync(quarantine, { recursive: true })
  fs.renameSync(target, path.join(quarantine, name))
  moved.push(name)
}

quarantineFile('node_modules')
quarantineFile('bun.lockb')
if (fs.existsSync(path.join(studioRoot, 'bun.lock'))) {
  if (trackedByGit('bun.lock')) {
    execFileSync('git', ['checkout', '--', 'bun.lock'], { cwd: studioRoot, stdio: 'ignore' })
    restored.push('bun.lock')
  } else {
    quarantineFile('bun.lock')
  }
}

console.error(
  [
    '✗ 不要进 studio/ 单独 bun install —— 这里不是工作区根。',
    '',
    `宿主根是 ${host}（studio 是它的 submodule）。依赖只装一次，在仓库根：`,
    '',
    `    cd ${host} && bun install`,
    '',
    '到这里装会多出 studio/node_modules 第二棵树：',
    '  · 那棵树里的 vue / element-plus 与根的不是同一份实例',
    '    （症状：SSR 报 Cannot convert object to primitive value、Cannot read properties of null (reading \'ce\')）；',
    '  · 这次安装还会用 studio 自己的清单重解析并改写 studio/bun.lock。那份锁是',
    '    **studio 单独检出**（zjarlin/studio 的 CI）要用的，只能由 studio 那一侧生成，',
    '    不归宿主里的安装改。',
    '',
    moved.length > 0 ? `刚才写出来的 ${moved.join(' + ')} 已移到 ${quarantine}（要恢复现场就去那儿取回；它们不该存在）` : '',
    restored.length > 0 ? `${restored.join(' + ')} 已被这次安装改写，已按版本库内容还原 —— studio 单独检出的锁不能由宿主里的安装改动` : '',
    '',
    `    cd ${host} && bun install`
  ].join('\n')
)
process.exit(1)
