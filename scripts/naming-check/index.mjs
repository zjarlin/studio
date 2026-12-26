#!/usr/bin/env node
// 命名门禁：**包名一律 kebab-case，组件名一律 PascalCase**。
//
// 这两条以前只写在 `vue-component-convention.md` 里，靠评审记。结果是同一份代码里
// `components/DictTag/`（Pascal 目录）与 `components/ai-agent-chat/`（kebab 目录）并存，
// 看 import 的人无法判断哪一种是「对的」；包名一旦写进 `package.json` 的 name，
// 它还会成为 `exports` 子路径、`bun run --cwd` 参数和邮件里的常量，改一次要全仓搜。
//
// 判据全部可机械检查：
//
//   1. 包名：任何 `package.json` 的 `name` 必须全小写连字符（scope 也是），
//      并且 `@zjarlin/<x>` 的 `<x>` 必须等于它所在的目录名。
//      `@zjarlin/iotAlert-ui` 这类写法既违反 npm 惯例，也让 `@zjarlin/<包>` 的正则匹配出错。
//   2. 组件目录：`<...>/components/<dir>` 与 `<...>/components/high-level/<dir>` 必须 kebab。
//      目录是**包标识**（要出现在 import 路径与 exports 键里），所以用 kebab；
//      大驼峰只属于组件名。
//   3. 组件文件：`.vue` 文件名必须 PascalCase（`index.vue` 只保留给文件式路由视图）。
//      文件名是组件名的一半，`defineOptions({ name })` 与 DevTools 都跟着它走。
//   4. 声明一致：组件目录里的 `defineOptions({ name })` 必须等于文件名；目录里若有一个
//      `<Dir>.vue` 同形文件（`kebab(文件名) === 目录名`），它必须是本组件的入口实现。
//   5. 目录名不得含大写字母：覆盖 `frontend/system-services/**` 与 `frontend/views/**`
//      这类「目录本身就是 import 路径一段」的位置。**没有例外目录**。
//
// 只查结构与名字，不判断命名好不好听——那是评审的事。

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { studioRel } from '../lib/packages.mjs'

/**
 * 扫描根：仓内所有可能放包与组件的目录（相对**当前检出形态**的仓库根）。
 *
 * 用 `scanRoots(appRoot)` 而不是常量表：studio 单独检出时 `packages/` 就在根上，
 * 没有 `studio/` 这一层；常量表写死 `studio/packages` 会让那条 CI 直接报
 * 「不是应用仓库根」——看起来像仓库缺目录，实际只是形状不同。
 */
export function scanRoots(appRoot) {
  return [
    studioRel(appRoot, 'packages'),
    'ui/src',
    'ui/scripts',
    'backend-ts/src',
    'backend-ts/scripts'
  ]
}

/** 宿主检出形态的扫描根（兼容旧引用；门禁内部一律用 `scanRoots(appRoot)`）。 */
export const SCAN_ROOTS = ['studio/packages', 'ui/src', 'ui/scripts', 'backend-ts/src', 'backend-ts/scripts']

/** kebab：小写字母/数字，单词之间一个连字符。 */
export const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** 包名：`scope/name`，两段都 kebab。 */
export const PACKAGE = /^(@[a-z][a-z0-9]*(-[a-z0-9]+)*\/)?[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** 组件名：PascalCase，允许数字（`Scada3d`、`IotAlert`）。 */
export const PASCAL = /^[A-Z][A-Za-z0-9]*$/

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.turbo', '.pack', 'coverage', 'artifacts', 'target'])
/** 组件目录里不是「组件」的子目录。 */
const NON_NAMESPACES = new Set(['src', 'docs', 'assets'])

const read = (p) => readFileSync(p, 'utf8')
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()
const toPosix = (p) => p.split('\\').join('/')

export function kebabOf(name) {
  const step = (s) => s.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').replace(/(?<=[A-Z])(?=[A-Z][a-z])/g, '-')
  return step(name).toLowerCase()
}

function walk(dir, acc = []) {
  if (!isDir(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(join(dir, entry.name), acc)
    } else acc.push(join(dir, entry.name))
  }
  return acc
}

/** 一条路径里 `components` 之后的段：用于判断「这是组件目录还是组件目录里的子目录」。 */
function segmentsAfterComponents(path) {
  const parts = toPosix(path).split('/')
  const index = parts.lastIndexOf('components')
  return index < 0 ? [] : parts.slice(index + 1)
}

const DEFINE_NAME = /defineOptions\(\s*\{[^}]*?\bname\s*:\s*['"]([A-Za-z0-9_]+)['"]/s

/**
 * 包名与目录名不对应的例外：已发布到 npm 的中央包改名要换发行名与全部消费方，
 * 由专门的发版流程处理，不在普通改目录时顺手改。
 */
const NAME_DIR_EXCEPTIONS = { '@zjarlin/plugin-sdk': 'std-plugin-sdk' }

/**
 * @param {string} appRoot 应用仓库根（含 `studio/`）
 */
export function checkNaming(appRoot) {
  const problems = []
  const stats = { packages: 0, componentDirs: 0, componentFiles: 0, identifierDirs: 0 }

  for (const root of scanRoots(appRoot)) {
    const base = join(appRoot, root)
    if (!isDir(base)) continue
    for (const file of walk(base)) {
      const at = toPosix(relative(appRoot, file))
      const baseName = file.split('/').pop()

      // —— 第 1 条：包名 ——
      if (baseName === 'package.json') {
        let manifest
        try {
          manifest = JSON.parse(read(file))
        } catch (error) {
          problems.push(`${at}: package.json 不是合法 JSON（${error.message}）`)
          continue
        }
        if (!manifest.name) continue
        stats.packages += 1
        if (!PACKAGE.test(manifest.name)) {
          problems.push(
            `${at}: 包名 \`${manifest.name}\` 不是 kebab-case。` +
              `包名会出现在 exports 子路径、\`--filter\` 参数与 import 里，统一小写连字符；` +
              `大驼峰只留给组件名（例如 \`@zjarlin/iot-alert\`，不是 \`@zjarlin/iotAlert-ui\`）。`
          )
        }
        // 目录名同样是包名的一半：`import '@zjarlin/iotAlert-ui'` 是错的，
        // `file:../studio/packages/biz/iot/IotAlert` 这种路径也是错的 —— 它们指向同一个包，
        // 而 grep 旧名、`--filter`、CI 缓存键都按目录名走。只查 `name` 字段会漏掉这一半。
        const dirName = at.split('/').slice(-2)[0]
        if (!KEBAB.test(dirName)) {
          problems.push(
            `${at}: 包所在目录 \`${dirName}\` 不是 kebab-case。` +
              `目录名与 \`package.json\` 的 \`name\` 是同一个包名的两个写法，` +
              `一律小写连字符（\`iot-alert-ui/\`，不是 \`IotAlertUi/\`、也不是 \`iotAlertUi/\`）。`
          )
        }
        // `@zjarlin/foo` 必须住在 `foo/` 里：门禁只认这一个名字，包名和目录名
        // 写成两个名字，改一处漏一处就会留下两边对不上的包。目录名或包名已经
        // 因形状不合格报过的那条不再重复报同一个名字。
        if (
          manifest.name.startsWith('@zjarlin/') &&
          KEBAB.test(dirName) &&
          KEBAB.test(manifest.name.slice('@zjarlin/'.length)) &&
          NAME_DIR_EXCEPTIONS[manifest.name] !== dirName
        ) {
          const declared = manifest.name.slice('@zjarlin/'.length)
          if (declared !== dirName) {
            problems.push(
              `${at}: 包名 \`${manifest.name}\` 与所在目录 \`${dirName}\` 不一致。` +
                `\`@zjarlin/\` 后面跟的名字必须和目录名相同，改成 \`${dirName}\` 或把目录改成 \`${declared}/\`。`
            )
          }
        }
        continue
      }

      const after = segmentsAfterComponents(file)
      // —— 第 3 条：组件文件名 ——
      // 范围是**所有** `.vue`：视图也是组件，`index.vue` 是文件式路由的保留名。
      if (baseName.endsWith('.vue')) {
        const stem = baseName.slice(0, -4)
        const inComponents = after.length > 0
        if (stem !== 'index') {
          stats.componentFiles += 1
          if (!PASCAL.test(stem)) {
            problems.push(
              `${at}: 组件文件名 \`${baseName}\` 不是 PascalCase。` +
                `组件名（文件名 / \`defineOptions({ name })\` / DevTools 里的名字）用大驼峰；` +
                `目录与包名才用 kebab。`
            )
          }
        }
        // —— 第 4 条：声明一致（只查组件目录里的实现文件） ——
        if (inComponents && stem !== 'index') {
          const match = DEFINE_NAME.exec(read(file))
          if (match && match[1] !== stem) {
            problems.push(
              `${at}: \`defineOptions({ name: '${match[1]}' })\` 与文件名 \`${stem}\` 不一致。` +
                `同一个组件在 import、DevTools 与文档里必须是同一个名字。`
            )
          }
        }
      }
    }

    // —— 第 5 条：服务模块 / 视图目录不得含大写（组件目录由第 2 条以更严的 kebab 覆盖） ——
    for (const dir of collectIdentifierDirs(base)) {
      stats.identifierDirs += 1
      const name = dir.split('/').pop()
      if (!LOWER_DIR.test(name)) {
        problems.push(
          `${toPosix(relative(appRoot, dir))}: 目录名 \`${name}\` 含大写字母。` +
            `目录名会原样进入 import 说明符（\`@ui-kit/system-services/...\`）或页面键` +
            `（\`infra/file-config/index\`，也就是后端 \`system_menu.component\` 的值），` +
            `属于包标识，一律小写连字符；大驼峰只留给组件文件名与 \`defineOptions({ name })\`。`
        )
      }
    }

    // —— 第 2 条：组件目录（含一层分组 `high-level/`） ——
    for (const dir of collectComponentDirs(base)) {
      stats.componentDirs += 1
      const at = toPosix(relative(appRoot, dir))
      const name = dir.split('/').pop()
      if (!KEBAB.test(name)) {
        problems.push(
          `${at}: 组件目录 \`${name}\` 不是 kebab-case。目录是包标识（会出现在 import 路径与 ` +
            `\`exports\` 键里），用 \`dict-tag/\` 这种写法；组件名放在 \`DictTag.vue\` 里。`
        )
        continue
      }
      const direct = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.vue'))
        .map((e) => e.name.slice(0, -4))
      // 一个目录里只有一个 `.vue` = 单组件目录，目录名必须是它的 kebab：
      // `dict-tag/DictTag.vue`、`high-level/auth/Auth.vue`。
      // 多个 `.vue` 是命名空间（`ai-agent-chat/` 下有 Panel / Launcher / List …），
      // 目录名只描述这一组能力，不与某一个文件同名。
      if (direct.length !== 1) continue
      if (kebabOf(direct[0]) !== name) {
        problems.push(
          `${at}: 目录 \`${name}\` 与它唯一的实现文件 \`${direct[0]}.vue\` 不是同一名字。` +
            `单组件目录用组件名的 kebab（\`${kebabOf(direct[0])}/\`），否则 import 路径与组件名各说一套。`
        )
      }
    }
  }

  return { problems, ...stats }
}

/**
 * 第 5 条的范围：目录名参与 import / 页面键的位置。
 *
 * 两种目录名会原样成为别人眼里的标识符：
 *
 * - `frontend/system-services/<...>/<dir>/` 逐段进入 `@ui-kit/system-services/system/sms/sms-channel`
 *   这类说明符，是**包标识**。
 * - `frontend/views/<...>/<dir>/` 逐段构成页面键 `<dir>/index`，而页面键就是后端
 *   `system_menu.component` 的值（`infra/file-config/index`），也是 `pages.ts` 里
 *   `pages[component]` 的键。
 *
 * 两者都没有理由带大写，改名只是同一次 `git mv` + 引用替换。
 *
 * `views/**` 曾经是例外：那时页面目录名里还有 `apiAccessLog` / `IotDriverBinding` 这类
 * 从 yudao / 生成器带过来的身份，改它要连带一条改 `system_menu.component` 的迁移，并让
 * 前后端同一次发布。这笔债在 2026-11 还掉了 —— 目录已全部 kebab，迁移
 * `V20261125_100000__menu_component_kebab_case` 把库里那 4 行 `component` 一起改名。
 * **不要再把 `views/**` 加回豁免名单**：一加豁免，新页面目录就会重新长出 `IotDeviceData/`。
 *
 * `components/**` 不在此列：第 2 条已经要求得比「不含大写」更严（kebab-case），
 * 同一条错报两遍只会让输出变长，不增加信息。
 */
const IDENTIFIER_DIR_ROOTS = new Set(['system-services', 'views'])
/** 目录名形状：不得含大写；点、下划线、连字符都可以（`__mocks__`、`.storybook`、`dict-tag`）。 */
const LOWER_DIR = /^[a-z0-9._-]+$/

/**
 * 第 5 条收集：`<...>/system-services/**` 与 `<...>/views/**` 的每一层目录名。
 *
 * 这两棵树的目录名会逐段进入 import 说明符（`@ui-kit/system-services/system/sms/sms-channel`）
 * 或页面键（`infra/file-config/index`），所以任意一层带大写都是标识符带大写。
 * `components/**` 由第 2 条覆盖，这里不重复收集。
 */
function collectIdentifierDirs(root) {
  const out = []
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue
      const child = join(dir, entry.name)
      if (IDENTIFIER_DIR_ROOTS.has(entry.name)) {
        collectTree(child, out)
        continue
      }
      visit(child)
    }
  }
  visit(root)
  return out
}

/** 逐层收子目录（`system-services` 允许领域内任意深度分组）。 */
function collectTree(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue
    const child = join(dir, entry.name)
    out.push(child)
    collectTree(child, out)
  }
}

/** 组件目录 = `components/<dir>` 与 `components/high-level/<dir>`。 */
function collectComponentDirs(root) {
  const out = []
  const visit = (dir, depth, underComponents) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue
      const child = join(dir, entry.name)
      if (underComponents) {
        // 进了 `components/` 之后再带 `package.json` 的，是**包**不是组件命名空间：
        // 包分组目录现在也叫 `packages/common/components/`（`canvas-kernel` 等子包
        // 住在里面），不排掉就会把包当组件目录查。
        if (existsSync(join(child, 'package.json'))) continue
        if (depth === 1 && entry.name === 'high-level') {
          visit(child, depth + 1, true)
          continue
        }
        if (depth === 1 && NON_NAMESPACES.has(entry.name)) continue
        if (depth === 1 || (depth === 2 && entry.name !== 'high-level')) out.push(child)
        continue
      }
      if (entry.name === 'components') visit(child, 1, true)
      else visit(child, 0, false)
    }
  }
  visit(root, 0, false)
  return out
}

export { walk, isDir, toPosix }
