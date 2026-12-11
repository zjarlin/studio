#!/usr/bin/env node
// 「一个功能 = 一个包 = 装一个依赖就完整组装」的门禁入口。
//
// 用法（在应用仓库根）：
//   node studio/scripts/feature-package-check/cli.mjs [appRoot]
//
// 只读，不写任何文件；CI 里作为独立步骤，非 0 即中断构建。
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { checkBackendHalves, checkFeaturePackages, checkGeneratorsOutsideSource, checkHostDependencies, checkInstalledMenus, checkManualForms, checkNoSidecarPageConfig, checkPackageDelivery, checkPageAnchorSettings, checkSingleMenuVisibility, checkTestPlacement, checkTreeKitUsage, summarize, CONTRACT } from './index.mjs'
import { checkPackageBoundaries } from './boundaries.mjs'
import { checkHostScripts } from './host-scripts.mjs'
import { hostRootFrom, studioRel } from '../lib/packages.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// 默认把「本脚本所在仓库」当作应用根：studio/scripts/<x> -> 上溯三级。
// 仓库根：宿主检出是 `water-treatment/`，studio 单独检出是 studio 自己。
// 不能用 `resolve(here, '../../..')` 数层数 —— 两种形态层数不同，
// 数错了得到 `/tmp`，症状是 `Cannot find module 'typescript'`（看起来像依赖没装）。
const appRoot = resolve(process.argv[2] ?? hostRootFrom(import.meta.url))

// 两种检出形态：宿主是 `studio/packages`，studio 单独检出是 `packages`。
if (!existsSync(resolve(appRoot, studioRel(appRoot, 'packages')))) {
  console.error(`[feature-package-check] 不是应用仓库根（缺少 studio/packages 或 packages）：${appRoot}`)
  process.exit(2)
}

const coverage = summarize(appRoot)
const { problems } = checkFeaturePackages(appRoot)

// `summarize` 覆盖所有带页面目录（`src/views` / `frontend/views`）的包，
// `checkFeaturePackages` 只深入已合规的包；这里补上「有页面目录但连清单都没有」的缺口，
// 避免半成品包静默通过。纯后端包没有页面目录，不会出现在 coverage 里。
//
// 注意：`pages` 为 null **不是**缺陷 —— 页面目录本身就是契约（约定优于配置），
// 没写 `pages.ts` 的包由 `page-catalog` 按目录装配。这里只拦「目录在、清单不在」。
const reported = new Set(problems.map((p) => p.slice(0, p.search(/[：(:]/))))
for (const item of coverage) {
  if (item.name !== '(无 package.json)' || reported.has(item.key)) continue
  problems.push(`${item.key}：有 ${item.viewsDirective}/ 但没有 package.json`)
}

// 第七条：后端下发的菜单页面必须来自「宿主真的装了」的功能包，否则点进去是空页
// （某宿主的告警/规则就是这样丢的：包拆出来了，宿主没加依赖）。
const menuCheck = checkInstalledMenus(appRoot)
problems.push(...menuCheck.problems)

// 第八条：宿主声明的 studio 依赖必须真实存在，否则「装一个依赖」在干净检出上就失败
// （某宿主的 main 曾引用 studio 里不存在的 @zjarlin/axios-configuration）。
problems.push(...checkHostDependencies(appRoot).problems)

// 第九条：页面锚点的每个键都必须是 `meta-fields.ts` 注册过的字段（拼错的键不会报错，
// 只会静默不生效）；由 ≥2 个包供页面的目录必须有一个页面写 `parent` 钉住 URL，
// 否则拆包 / 缺包会让目录 URL 退回拼音，旧目录行认不到 → 停用，目录上的角色授权一并丢失。
problems.push(...checkPageAnchorSettings(appRoot).problems)

// 第十二条：源码里禁止出现 `pages.config.json` 这一类旁路页面配置。页面的事实只写在自己的
// `v-meta` 里，配置层已整层删除；这条防止它以任何形式复活（文件本身、或代码里还在读它）。
problems.push(...checkNoSidecarPageConfig(appRoot).problems)

// 第十三条：树操作只有一个实现（`@zjarlin/tree-kit`）。平铺列表转树在这仓里被手写过六遍，
// 每份都带着自己的坑（改入参、叶子挂空 children、成环死循环或静默丢节点）；统一之后这些坑
// 只在一个地方踩过并写成了契约。这条拦「又写一份」，判据只认树语义的标识符，不误伤 AST/绘图。
problems.push(...checkTreeKitUsage(appRoot).problems)

// 第十四条：菜单显隐只有一个判据（后端 `visible` / 源码 `hidden`）。移动壳不挂菜单，
// 要菜单就是 inject `MENU_ITEMS`（与后台侧栏同一份）；不存在「PC 显示、手机隐藏」的第二个开关。
problems.push(...checkSingleMenuVisibility(appRoot).problems)

// 第十五条：测试文件必须待在包/工具自己的 `tests/`（或 `test/`）目录，不许与源码同目录。
// 判据只看路径：`*.test.*` / `*.spec.*` 出现在 `frontend/`、`backend/`、`src/` 之类目录即红。
const testPlacement = checkTestPlacement(appRoot)
problems.push(...testPlacement.problems)
// 第十六条：生成物一律不进源码目录。它与第十五条同族（都是「文件住错地方」），
// 判据都只看路径；但代价不同：测试住错地方只是难看，生成物住错地方会让
// 「src/ 里哪些能改」变成靠记，而且下一次生成就把手改抹掉。
const generators = checkGeneratorsOutsideSource(appRoot)
problems.push(...generators.problems)

// 第十八条：包根不留开发脚手架，制品不含测试与 tsconfig。包按源码发布，`files` 就是交付面；
// 不写白名单时 `npm pack` 会把 `tests/`、`tsconfig.json` 一起发出去。同一处还拦
// `PreviewWrapper.vue` 这类「按宿主目录形状解析」的脚手架住进业务包 —— 搬一层就静默失效。
const delivery = checkPackageDelivery(appRoot)
problems.push(...delivery.problems)

// 第十七条：装了后端半边就必须进生成物。三个生成器的判据是「宿主装了的包」
// （`ui` ∪ `backend-ts` 的直接依赖），所以接新包只改 `ui` 那一处；但 bun workspaces
// 会把成员 hoist 到根 `node_modules` —— 推导链断掉的症状不是解析失败，而是端点静默
// 不挂（线上 404、构建与类型检查全绿），`system-logger` 就这么丢过四个端点。
const backendHalves = checkBackendHalves(appRoot)
problems.push(...backendHalves.problems)

// 第十条：包级边界。上面九条都只认「带页面目录的页面包」，组态的能力包（kernel / host /
// widgets / fbd / cad / editor / agent / flow）一个页面都没有，一条规则都轮不到它们，
// 而它们正是最容易坏的三处：清单漂移、跨包相对路径、伸手进别人 `src/`，外加包级成环。
const boundaries = checkPackageBoundaries(appRoot)
problems.push(...boundaries.problems)

// 第十一条：宿主 `ui/package.json` 里裸 `node` 起的验收脚本。拆包后 studio 源码一律按浅别名互引
// （`@canvas-kernel/*` / `@scada-*`），只有 Vite 与 `tsc` 认识；裸 `node` 进来就是
// `ERR_MODULE_NOT_FOUND`，而 CI 是 `set -eu`，一条红后面全不跑。这条把它固化成静态检查：
// 沿相对 import 走传递闭包，闭包里命中 studio 别名的脚本必须带 `--import register-dependencies.mjs`。
const hostScripts = checkHostScripts(appRoot)
problems.push(...hostScripts.problems)

// 第十九条：字段录入表单一律由契约渲染。手写 `el-form` 等于把契约复制到前端 ——
// 契约改了页面不跟着变，症状是「表单项少了 / 还能提交空值」，没有任何报错。
// 放行三种：搜索栏（`:inline="true"`）、逐条登记了理由的白名单、`MetadataForm` 自己。
const manualForms = checkManualForms(appRoot)
problems.push(...manualForms.problems)

if (problems.length) {
  console.error(`[feature-package-check] 不合格 ${problems.length} 项：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

console.log(
  `[feature-package-check] 通过：${coverage.length} 个页面包都是「一个功能一个包 + 装一个依赖就完备组装」` +
    `（包清单契约、半成品包、依赖声明、平行目录、跨切片引用、悬空引用、页面锚点与目录登记 均为 0；页面形状字段都在 \`defineOptions\` 里）；` +
    `组态 ${boundaries.packages} 个功能包的包级边界（清单契约、跨包相对引用、深层 src、包级成环）无问题；` +
    `后端下发的 ${menuCheck.components} 个菜单页面都由已安装的功能包提供，` +
    `带后端半边的 ${backendHalves.checked} 个包都出现在对应的生成物里（判据 = ui ∪ backend-ts 的直接依赖），` +
    `宿主声明的 studio 依赖全部可解析；` +
    `宿主 ${hostScripts.checked} 条验收脚本里 ${hostScripts.guarded} 条按源码别名解析，全部带别名加载器；` +
    ` ${testPlacement.checked} 个测试文件都放在自己的 \`tests/\` / \`test/\` 目录；` +
    ` ${delivery.checked} 个包的 \`files\` 白名单都排掉了测试与 tsconfig、包根没有预览脚手架；` +
    `扫描的 ${generators.checked} 个源码文件里没有生成物（\`generated/\` 之外 0 个）；` +
    ` ${manualForms.checked} 个带 \`<el-form\` 的 Vue 文件里，只有搜索栏 / 白名单 / \`MetadataForm\` 自己。`
)
