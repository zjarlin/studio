// 依赖的物理位置：**不要**再假设「包都在 `ui/node_modules`」。
//
// 本仓用 bun workspaces 安装（`bunfig.toml` 里 `linker = "hoisted"`），实际布局是：
//   - 绝大多数包被提升到**仓库根** `node_modules`；
//   - 只有「版本与根不一致」的包才会在 `<workspace>/node_modules` 里留一份自己的副本
//     （当前是 `ui` 的 `@types/node` 22.x 对根的 24.x）；
//   - `@zjarlin/*` 工作区包是根 `node_modules/@zjarlin` 下的符号链接。
//
// 所以历史写法 `path.join(root, 'ui/node_modules', name)` 在 hoisted 布局下指向
// **不存在的路径**，症状是 `ENOENT: .../ui/node_modules/element-plus/...` 这类
// 构建期静默失败（`vite build` 读不到 asset、page-symbols 报 `uninstalled-package`）。
//
// 解析顺序是「谁离调用者近谁优先」：先宿主 `ui/`（宿主清单是这些脚本的 peer 来源），
// 再仓库根，最后后端；命中即返回**真路径**（解掉符号链接，工作区包因此指回 `studio/packages`）。
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 可能的安装根，按解析优先级排列。 */
export function installRoots(appRoot) {
  return ['ui', '', 'backend-ts'].map((workspace) => join(appRoot, workspace, 'node_modules'))
}

function realDirectory(candidate) {
  try {
    return statSync(realpathSync(candidate)).isDirectory() ? realpathSync(candidate) : undefined
  } catch {
    return undefined
  }
}

/**
 * 从哪里 `require`：宿主 `ui/package.json` 优先，其次工作区根 `package.json`。
 *
 * **两种检出形态都要能跑**，这是本仓的一条硬约束：
 *   - 宿主仓库（`water-treatment`）里 studio 是 submodule，依赖由宿主声明，
 *     所以 `ui/package.json` 才是「这些脚本的 peer 来源」；
 *   - studio 单独检出（GitHub Actions 的 `zjarlin/studio` 仓库）时根本没有 `ui/`，
 *     它自己的工作区根 `package.json` 就是真源。
 *
 * 写死 `ui/package.json` 的后果不是「报错」，而是 `createRequire` 指向一个不存在的
 * 路径后再解析，得到 `MODULE_NOT_FOUND` —— 看起来像依赖没装，实际是路径形态不对。
 */
export function requireFrom(appRoot) {
  for (const manifest of [join(appRoot, 'ui', 'package.json'), join(appRoot, 'package.json')]) {
    if (existsSync(manifest)) return createRequire(manifest)
  }
  throw new Error(`${appRoot} 下既没有 ui/package.json 也没有 package.json，无法建立 require 上下文`)
}

/**
 * 包的安装目录（真路径，符号链接已解开）。没装返回 `undefined`。
 *
 * 先扫安装根：这样连**没有导出 `./package.json`** 的包（例如
 * `@mlightcad/libredwg-web` 的 `exports` 只有 `"."`）也能定位；扫不到再交给
 * Node 的解析器兜底（它认得 `exports` 与条件导出）。
 */
export function packageDirectory(appRoot, name) {
  for (const root of installRoots(appRoot)) {
    const directory = realDirectory(join(root, name))
    if (directory !== undefined) return directory
  }
  try {
    const resolved = hostRequire(appRoot)?.resolve(`${name}/package.json`)
    return resolved === undefined ? undefined : dirname(resolved)
  } catch {
    return undefined
  }
}

/** 包内某个相对路径的绝对路径；包没装返回 `undefined`。 */
export function packagePath(appRoot, name, ...segments) {
  const directory = packageDirectory(appRoot, name)
  return directory === undefined ? undefined : join(directory, ...segments)
}

/** 包的清单路径；包没装返回 `undefined`。 */
export function packageManifest(appRoot, name) {
  return packagePath(appRoot, name, 'package.json')
}

/** 包的安装版本；包没装（或清单坏了）返回 `undefined`，调用方据此走「未安装」分支。 */
export function packageVersion(appRoot, name) {
  const manifest = packageManifest(appRoot, name)
  if (manifest === undefined) return undefined
  try {
    return JSON.parse(readFileSync(manifest, 'utf8')).version
  } catch {
    return undefined
  }
}

/**
 * 检出形态：宿主仓库，还是 studio 单独检出。
 *
 * 这两形态的**目录形状不同**，而且不同得不是「多一层/少一层」：
 *   - 宿主仓库（`water-treatment`）：studio 是 submodule，根下并列 `ui/`、`backend-ts/`、
 *     `studio/`，所以 studio 侧的一切都挂在 `studio/` 前缀下；
 *   - studio 单独检出（`zjarlin/studio` 仓库）：`packages/`、`scripts/` 就在根上，
 *     **压根没有 `studio/` 这一层**，也没有 `ui/`。
 *
 * 门禁里到处写死 `join(appRoot,'studio','packages')` 的后果不是报错，而是
 * 「不是应用仓库根（缺少 studio/packages）」——单独检出的 CI 因此整条流水线红，
 * 而人读到的结论是「仓库少了目录」，于是去查 pin，方向就错了。
 *
 * 判据与 `hostRootFrom` 同一口径：`ui/` 必须是**真目录**（软链不算）。
 */
export function isHostCheckout(appRoot) {
  const ui = join(appRoot, 'ui')
  if (!existsSync(join(ui, 'package.json'))) return false
  try {
    return realpathSync(ui) === join(realpathSync(appRoot), 'ui')
  } catch {
    return false
  }
}

/**
 * studio 在本仓的相对前缀（posix，无尾斜杠）：宿主检出 `studio`，单独检出 `''`。
 *
 * 判据是**目录形状**而不是 `isHostCheckout`：门禁的测试夹具是「只有 `studio/packages`
 * 的临时目录」，既没有 `ui/` 也没有 `bunfig.toml`。用宿主判定去选前缀会让夹具全部落到
 * `''`，于是每个用例都变成「扫描根不存在 → 0 个问题 → 绿灯」，门禁退化成空转。
 * 所以这里只问一件事：包到底长在 `studio/packages` 还是 `packages`。
 */
export function studioPrefix(appRoot) {
  if (existsSync(join(appRoot, 'studio', 'packages'))) return 'studio'
  if (existsSync(join(appRoot, 'packages'))) return ''
  // 两种都没有：保留宿主形状，让「缺少 studio/packages」这条报错照旧可读。
  return 'studio'
}

/** studio 侧相对路径的绝对形式：`studioDir(root, 'packages', 'biz')`。 */
export function studioDir(appRoot, ...segments) {
  return join(appRoot, studioPrefix(appRoot), ...segments)
}

/** 同上，但返回**相对仓库根的 posix 串**（`studio/packages` / `packages`），给「扫描根表」用。 */
export function studioRel(appRoot, ...segments) {
  return [studioPrefix(appRoot), ...segments].filter(Boolean).join('/')
}

/**
 * 把仓库里写死的 `studio/...` 相对路径映射到当前检出形态。
 *
 * 别名表（`feature-package-check/aliases.mjs`）与一批「扫描根」是按宿主形状登记的字面量，
 * 单独检出时它们全部指向不存在的 `studio/packages/...`：解析不出来不是抛错，而是
 * 「这条别名没人用」—— 于是图少了半边、耦合判据从「很近」翻成「够不着」，
 * 结论错得很安静。所以在**唯一**的拼接点上做映射，别去改那张表。
 *
 * 绝对路径与不以 `studio/` 开头的相对路径原样返回。
 */
export function mapStudioPath(appRoot, target) {
  if (isAbsolute(target) || studioPrefix(appRoot) === 'studio') return target
  // 单独检出：`studio/packages/x` → `packages/x`；`ui/...` / `backend-ts/...` 不存在，
  // 调用方按 existsSync 过滤后自然为空（这些根本来就只属于宿主）。
  return target.startsWith('studio/') ? target.slice('studio/'.length) : target
}

/**
 * 从某个文件出发，向上找「本仓的工作区根」。
 *
 * 两种检出形态必须都成立：
 *   - **宿主仓库**：studio 是 submodule，宿主根下有 `ui/package.json`。返回宿主根，
 *     因为依赖是宿主声明的（`ui/package.json` 是 peer 真源）。
 *   - **studio 单独检出**（GitHub Actions 的 zjarlin/studio 仓库）：没有 `ui/`，
 *     返回**最近的含 `workspaces` 的 package.json 所在目录**（studio 自己的工作区根）。
 *
 * 为什么不能用 `new URL('../../../..', import.meta.url)` 数层数：层数在两种形态下不同
 * （studio 嵌在宿主里时多一层），数错了得到 `/tmp` 这样的目录，报错是
 * `Cannot find module 'typescript'` —— 看起来像依赖没装，实际是根算错了。
 */
export function hostRootFrom(startUrl) {
  const start = dirname(fileURLToPath(String(startUrl)))
  const chain = []
  for (let current = start; ; current = dirname(current)) {
    chain.push(current)
    if (dirname(current) === current) break
  }

  // 第一遍：宿主根 —— `ui/` 与 `studio/` **真的长在这个目录里**。
  //
  // 只需要 `existsSync(join(directory,'ui','package.json'))` 是不够的：任意一个
  // 「同级有个名为 ui 的软链」的位置都会被误判成宿主根（实测 `/tmp/ui → 宿主/ui`
  // 让 `/tmp` 被当成宿主，studio 单独检出时的 `typescript` 就一路向上解析到那个软链）。
  // 所以这里要求 `realpath(directory/ui)` 的父目录就是 `realpath(directory)` ——
  // 软链形式天然不满足，符号链接被解开后落在别处，父目录也就不是这里了。
  const host = chain.find((directory) => {
    const ui = join(directory, 'ui')
    if (!existsSync(join(ui, 'package.json'))) return false
    try {
      return realpathSync(ui) === join(realpathSync(directory), 'ui')
    } catch {
      return false
    }
  })
  if (host !== undefined) return host

  // 第二遍：studio 单独检出，最近的带 `workspaces` 的清单就是工作区根。
  for (const directory of chain) {
    const manifest = join(directory, 'package.json')
    if (!existsSync(manifest)) continue
    try {
      if (Array.isArray(JSON.parse(readFileSync(manifest, 'utf8')).workspaces)) return directory
    } catch {
      // 清单坏了由别的门禁报，这里继续往上找。
    }
  }

  throw new Error(`从 ${startUrl} 向上找不到工作区根（既没有 ui/package.json，也没有带 workspaces 的 package.json）`)
}
