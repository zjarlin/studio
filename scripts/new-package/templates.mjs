// 功能包的最小模板： 每种「半边组合」只有一种合法形状。
//
// 为什么要有模板而不是继续复制粘贴：本仓此刻有 101 份 `package.json`、1205 条依赖声明
// （204 个包名 / 232 种 `name@spec` 写法 / 709 条 `workspace:*`）。迁移前同一件事
// （「我要 vue」）有 `^3.5.0` / `3.5.12` / `3.5.44` 三种写法同时存在，谁对谁错只能靠
// 比对锁文件；现在版本收进根 catalogs，模板按用途写 `catalog:<组>`。模板把「最小可用功能」
// 定成一组**确定的**字段，新包不再做选择。
//
// 「最小」的口径：**模板渲染出来的文件真的 import 了什么**，而不是「本仓最常见的几个」。
// 两者在本仓会给出不同答案（`@zjarlin/ui-foundation` 被 49% 的 UI 包声明，但模板一行都没
// import 它），而「因为大家都这么写」正是这次要消灭的东西。频率只用来选**边界的形状**
// （peer 还是 dependencies、要不要 devDependencies），不直接充当清单内容。
// 数字现算：`node studio/scripts/new-package/frequency.mjs`；`tests/index.test.mjs` 用
// 「清单里有、源码没 import」与「源码 import 了、清单没写」两条用例把口径钉死。

/** 四类半边组合。与 `feature-package-check` 的目录判据一一对应。 */
export const KINDS = ['ui', 'ui-backend', 'backend', 'shared']

/**
 * 每类半边的目录骨架（相对包目录）。
 *
 * 只列「应当存在」的目录，不列文件：`renderKind` 先铺文件、再给**仍然为空**的目录补
 * `.gitkeep`。手写一份清单一列到底的话，`shared/` 这种既有 `index.ts` 又有 `.gitkeep`
 * 的目录会凭空多出一个文件，而 `feature-package-check` 的「平行目录」判据会把它当成
 * 一处没人引用的实现。
 */
const DIRS = {
  ui: ['frontend/views', 'frontend/components', 'shared', 'tests'],
  'ui-backend': ['frontend/views', 'frontend/components', 'backend/controller', 'backend/service', 'backend/model', 'shared', 'tests'],
  backend: ['backend/controller', 'backend/service', 'backend/model', 'shared', 'tests'],
  shared: ['shared', 'tests']
}

/**
 * UI 侧边的 peer 清单：`peerDependencies` 与 `peerDependenciesMeta` 必须同序同名。
 *
 * 五条正好对应模板真实用到的五样东西（**不是**「本仓最常见的那几个」）：
 *   * `vue` — `index.vue` 的 `<script setup>` 里 `import { ref }`；
 *   * `element-plus` — 页面里的 `v-loading` 指令（由宿主全局注册，不在包内 import）；
 *   * `@zjarlin/ui-kit` — 页面里的 `<ContentWrap>`（同上，宿主全局注册）；
 *   * `@zjarlin/http` — `shared/api.ts` 的 `HOST_REQUEST_CLIENT` / `RequestClient`；
 *   * `@zjarlin/cordis-ext` — `shared/api.ts` 的 `@Single` / `@inject`（后端半边也用它）。
 *
 * 这里刻意**没有** `@zjarlin/ui-foundation`（本仓 32/65 的 UI 半边都在用它）：模板一行都
 * 没 import，加上就是「因为大家都这么写」。需要 `PageResult` / 分页类型时再补一行 peer。
 */
const UI_PEERS = ['vue', 'element-plus', '@zjarlin/http', '@zjarlin/cordis-ext', '@zjarlin/ui-kit']

/** 渲染时必须提供的参数名；缺一个即抛错。 */
export const REQUIRED = ['name', 'pascal', 'kebab', 'description', 'title', 'route', 'slice']

/** 模板里的占位符 → 由 `scaffold` 一次性渲染；渲染后仍有残留必须失败。 */
export const PLACEHOLDERS = ['__NAME__', '__DESCRIPTION__', '__SLICE__', '__TITLE__', '__ROUTE__']

const FRONTEND_INDEX_TS = `// 前端半边入口（可选）。
//
// **页面不在这里登记**：宿主按目录约定发现页面 —— 只要包内有 \`frontend/views/\`，
// 每个 \`.vue\` 都是候选页面，菜单由它的 \`v-meta\` 锚点（\`name\` + \`parentName\`）决定。
// 装一个依赖就出菜单，不需要手写 \`pages.ts\`，也不需要再挂一份路由表。
//
// 这个文件只给「想从包名直接 import 点东西」的调用方留一个稳定出口；
// 页面内部实现请走 \`包名/frontend/*\`。
export {}
`

const VIEW_INDEX_VUE = `<script setup lang="ts">
import { ref } from 'vue'

// 页面只做编排：类型、模型、请求都在 \`shared/\` 与 \`backend/\`，页面里不出现接口定义。
const loading = ref(false)
</script>

<template>
  <!-- \`v-meta\` 是这一页在菜单里的**唯一**事实：parentName 建目录，name 是菜单名。
       目录 URL 由某个同级页面写 \`parent\` 钉住；单包独占目录不需要。 -->
  <ContentWrap v-meta="{ parentName: '__TITLE__', name: '__TITLE__' }">
    <span v-loading="loading">__TITLE__</span>
  </ContentWrap>
</template>
`

const SHARED_INDEX = `// 契约半边：页面、Controller、其它功能包都只认这里的符号。
//
// 形状照抄 Kotlin 的 \`service\` 契约：抽象类做 DI token（\`@Single\` 默认按类绑定），
// 浏览器侧实现（HTTP 适配器）在 \`shared/api.ts\`，服务端实现在 \`backend/\`。
// 不要在这里写默认实现 —— 一个契约两种默认实现，装配错的那天没人查得出来。
export interface __PASCAL__VO {
  id?: number
  name: string
}

export abstract class __PASCAL__Service {
  abstract page(params: { pageNo: number; pageSize: number }): Promise<{ list: __PASCAL__VO[]; total: number }>
}
`

const SHARED_API = `// 浏览器侧适配器：把契约翻译成对宿主后端的请求。
//
// 只做传输映射（URL + 参数形状），不写业务判断 —— 判据是「同一请求 JVM 与 TS 同结果」。
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { __PASCAL__Service, type __PASCAL__VO } from './index.ts'

@Single(__PASCAL__Service)
export class Http__PASCAL__Service extends __PASCAL__Service {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  page(params: { pageNo: number; pageSize: number }) {
    return this.request.get<{ list: __PASCAL__VO[]; total: number }>({ url: '__ROUTE__/page', params })
  }
}
`

const BACKEND_CONTROLLER = `// 端点编排：只认 Service，不碰库、不碰 SQL、不碰实体。
//
// 三件事必须显式写出来（各有一次性踩过的坑）：
//   1. \`@inject(Token)\` 的参数装饰器要显式写 token —— Bun 不生成 \`design:paramtypes\`，
//      依赖隐式元数据会得到「包内 tsc 通过、宿主启动期报 missing metadata」；
//   2. \`routeApp\` 在构造函数里赋值，不写字段初始化器 —— 初始化器早于参数属性赋值，
//      字段里读到的是 \`undefined\`；
//   3. Service 以**自身类**作 token（与 Koin \`@Single\` 默认行为一致）。
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  ApiController,
  defineHttpPlugin,
  queryText,
  type HttpPlugin
} from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
// 注入的是**后端实现类**（类自身作 token），不是 \`shared/\` 的抽象契约：
// 抽象契约已被前端 HTTP 适配器认领，两者共用一个 token 会得到 Ambiguous bindings。
import { __PASCAL__Service } from '../service/__KEBAB__-service.ts'

@Single(ApiController)
export class __PASCAL__Controller extends ApiController {
  readonly routeKey = '__ROUTE__'
  readonly routeApp: HttpPlugin<HttpContext>

  constructor(@inject(__PASCAL__Service) readonly service: __PASCAL__Service) {
    super()
    this.routeApp = defineHttpPlugin<HttpContext>(this.routeKey, (app) =>
      // 处理器拿到的 \`query\` 已是**解析好的对象**（不是在 \`request.url\` 里再切一次）：
      // \`queryText\` 会把重复键按「取第一个」处理，与旧协议 \`searchParams.get()\` 同义，
      // 直接 \`query.pageNo\` 在 \`?pageNo=1&pageNo=2\` 时会拿到数组。
      app.get('/page', ({ query }) =>
        this.service.page({
          pageNo: Number(queryText(query, 'pageNo') || '1'),
          pageSize: Number(queryText(query, 'pageSize') || '10')
        })
      )
    )
  }
}
`

const BACKEND_SERVICE = `// 业务：这里只描述「怎么查、怎么写」。
//
// ## 为什么它**不** extends \`shared/\` 的抽象契约
//
// 前端 HTTP 适配器（\`shared/api.ts\`）已经用 \`@Single(XxxService)\` 把抽象类绑成
// 浏览器侧的默认实现。后端实现若也 extends 这个抽象类并以它为 token，容器里就有
// 两个绑定者 —— \`get()\` 抛 \`Ambiguous bindings\`，而 \`getAll()\` 只是静默返回两个，
// 失败点离得很远。所以后端实现是**独立类 + 类自身作 token**（\`@Single()\`），
// 与 Kotlin \`@Single class PostReadService\` 的默认行为一致。
//
// 简单业务（一个聚合、无跨表事务）直接注入 \`GRM_DB\` 收窄成 \`Pick\`：多的能力不该
// 出现在实现里，否则「顺手」再建一个模型或换一次驱动就没人拦得住。
// 复杂业务（跨聚合 / 外部副作用 / 授权编排）才另建 \`__PASCAL__Repository\`。
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import type { __PASCAL__Row } from '../model/__KEBAB__-model.ts'

/** 本服务需要的连接表面：\`Pick\` 掉写侧与建模型的刀，业务里就拿不到它们。 */
export type __PASCAL__Db = Pick<Db, 'queries' | 'modelNamed'>

@Single()
export class __PASCAL__Service {
  constructor(@inject(GRM_DB) private readonly db: __PASCAL__Db) {}

  async page(params: { pageNo: number; pageSize: number }): Promise<{ list: __PASCAL__Row[]; total: number }> {
    // 模型名与属性名都是**驼峰**；表名 / 列名 / 引号风格由连接的命名策略给，
    // 于是本文件里不出现 \`create_time\`。
    const port = this.db.queries<__PASCAL__Row>('__MODEL__', ['id', 'name', 'createTime'])
    const { rows, totalRowCount } = await port.page({ pageNo: params.pageNo, pageSize: params.pageSize })
    return { list: [...rows], total: totalRowCount }
  }
}
`

const BACKEND_MODEL = `// 行形状：只有「数据长什么样」，没有一句业务判断、没有一次库访问。
//
// Controller 与用例都从这里取类型，于是「协议里少一个键」在编译期现形。
export interface __PASCAL__Row {
  readonly id: number
  readonly name: string
  readonly createTime: string
}
`

const BACKEND_CONTROLLERS = `// 本包贡献的 Controller 清单（\`@Single(ApiController)\` 的登记入口）。
//
// 宿主对这个子路径做**副作用 import**：\`backend-ts/scripts/bundle-controllers.ts\` 扫
// \`package.json\` 的直接依赖里谁导出 \`./controllers\`，于是「装一个包 = 全部 Controller
// 自动挂上」。代价是生成物可能过期，\`tests/controllers-manifest.test.ts\` 逐字比对拦住。
export { __PASCAL__Controller } from './controller/__KEBAB__-controller.ts'
export const CONTROLLERS = [__PASCAL__Controller]

import { __PASCAL__Controller } from './controller/__KEBAB__-controller.ts'
`

const BACKEND_INDEX = `export { __PASCAL__Controller } from './controller/__KEBAB__-controller.ts'
export { __PASCAL__Service } from './service/__KEBAB__-service.ts'
export type { __PASCAL__Db } from './service/__KEBAB__-service.ts'
export type { __PASCAL__Row } from './model/__KEBAB__-model.ts'
`

// 用例用 `bun:test`：包清单的 `test` 脚本是 `bun test tests`，与本仓 90 份 `.test.ts` 一致。
// 只 import `shared/index.ts`（零装饰器、零运行时依赖），所以它**不**需要 `GRM_DB` 之类的端口绑定。
const SHARED_TEST = `import { describe, expect, test } from 'bun:test'

import { __PASCAL__Service } from '../shared/index.ts'

describe('__PASCAL__ 契约', () => {
  test('抽象类可被 import 且是构造器（DI token 的前提）', () => {
    expect(typeof __PASCAL__Service).toBe('function')
  })

  // 不要断言 \`prototype.page\` 存在：\`abstract page()\` 只有类型、没有函数体，
  // 运行期原型上确实什么都没有。想测行为就测**实现类**（\`backend/\` 的 Service
  // 或 \`shared/api.ts\` 的适配器），那时它需要端口绑定，用例应自己 \`bindInstance\` 一个假实现。
})
`

const README = `# __TITLE__

包名 \`__NAME__\`。__DESCRIPTION__

## 范围

- 页面：\`frontend/views/__SLICE__/\`（由 \`v-meta\` 声明菜单锚点，**不写路由表**）。
- 契约：\`shared/index.ts\`（\`__PASCAL__Service\` 抽象类 + \`__PASCAL__VO\`）。
- 浏览器侧实现：\`shared/api.ts\`（\`@Single(__PASCAL__Service)\`，只做 URL + 参数映射）。
- 服务端实现：\`backend/\`（\`controller\` 编排、\`service\` 业务、\`model\` 行形状）。
- 后端端点基址：\`__ROUTE__\`（\`ApiController.routeKey\`，与 Kotlin 侧逐字一致）。

不做：

- 不在页面里定义接口类型或请求 URL（那是 \`shared/\` 的事）。
- 不写 \`pages.config.json\` 一类旁路配置；页面事实只在它自己的 \`v-meta\` 里。
- 不手工拼装 Controller（\`@Single(ApiController)\` + \`exports["./controllers"]\` 就够了）。

## 验收命令

\`\`\`bash
# 在仓库根；\`<pkg-dir>\` 是本包相对仓库根的目录（生成时打印）
bun run --cwd <pkg-dir> typecheck
bun run --cwd <pkg-dir> test
node studio/scripts/feature-package-check/cli.mjs
node studio/scripts/naming-check/cli.mjs
\`\`\`

## 装配

1. 宿主 \`ui/package.json\` 加依赖 \`"__NAME__": "workspace:*"\`（或本仓 \`ui/package.json\` 的 \`file:\` 指向）。
2. 若导出 \`./controllers\`，跑 \`bun run bundle:controllers\` 重新生成宿主装配表，不要手改生成物。
3. 若导出 \`./di\`，宿主 \`ui/src/host/registrations.ts\` 需要补一条按包的真实 import。
`

/**
 * tsconfig 的公共头部。
 *
 * 三件事必须一起写，缺一条就是下面那个具体症状（都实测过，见 README 的「已验证」表）：
 *   * 不产出 dist：宿主与页面包**直吃源码**，一旦 emit 就会出现两份模块身份；
 *   * `moduleResolution: "bundler"`：`@zjarlin/*` 的 `exports` 子路径（`/backend`、`/shared`）
 *     只有 bundler 解析才认；
 *   * `allowImportingTsExtensions`：本仓源码一律写 `./x.ts` 显式扩展名。
 *
 * `types` 是唯一按半边分叉的：浏览器半边要 `vite/client`（`import.meta.glob` 的声明），
 * 服务端半边要 `bun`（`@types/bun` 里带 `node:` 与 `Bun` 全局）。
 */
const TS_HEADER = [
  '{',
  '  // 只检查本包源码：不产出 dist，宿主与页面包直吃源码。',
  '  // 跨包把源码一起编译会让 @deepseek-ai/cordis 出现两份模块身份（ctx.get 全报不存在）。',
  '  "compilerOptions": {',
  '    "target": "ES2022",',
  '    "module": "Preserve",',
  '    "moduleDetection": "force",',
  '    "moduleResolution": "bundler",',
  '    "allowImportingTsExtensions": true,',
  '    "verbatimModuleSyntax": true,',
  '    "noEmit": true,',
  '    "strict": true,',
  '    "skipLibCheck": true,',
  '    "noFallthroughCasesInSwitch": true,',
  '    "noUncheckedIndexedAccess": true,',
  '    "noImplicitOverride": true,'
].join('\n')

/** 浏览器半边的编译器面：DOM 全局 + `import.meta.glob` + 装饰器（`shared/api.ts` 的 `@Single`）。 */
const UI_COMPILER_FLAGS = [
  '    // 页面要 DOM 全局与 `import.meta.glob` 的类型；`@Single` 需要装饰器开关。',
  '    "lib": ["ESNext", "DOM", "DOM.Iterable"],',
  '    "jsx": "preserve",',
  '    "jsxImportSource": "vue",',
  '    "experimentalDecorators": true,',
  '    // 宿主 `ui` 与 `backend-ts` 都开了这一条；包内不开就会「包内干净、装配处报 TS2379」。',
  '    "exactOptionalPropertyTypes": true,'
].join('\n')

/** 服务端半边：不开 DOM（服务端不该拿到 `document`），但必须开装饰器。 */
const BACKEND_COMPILER_FLAGS = [
  '    // 宿主 backend-ts 开了 exactOptionalPropertyTypes，包内不开就会「包内干净、装配处报 TS2379」。',
  '    "exactOptionalPropertyTypes": true,',
  '    // @inject(TOKEN) 是参数装饰器，不开会直接 TS1206。emitDecoratorMetadata **故意不开**：',
  '    // Bun 按进程级 tsconfig 决定是否生成它，包级设置无效，依赖隐式元数据只会得到「启动期才炸」。',
  '    "experimentalDecorators": true,'
].join('\n')

const INCLUDE = {
  ui: ['shared/**/*.ts', 'frontend/**/*.ts', 'frontend/**/*.vue', 'tests/**/*.ts'],
  'ui-backend': [
    'shared/**/*.ts',
    'backend/**/*.ts',
    'frontend/**/*.ts',
    'frontend/**/*.vue',
    'tests/**/*.ts'
  ],
  backend: ['backend/**/*.ts', 'shared/**/*.ts', 'tests/**/*.ts'],
  shared: ['shared/**/*.ts', 'tests/**/*.ts']
}

/**
 * 按半边产出 1～2 份 tsconfig。
 *
 * `ui-backend` 必须**两份** program，不能合成一份：合成之后后端文件也能看见 `document`、
 * 前端文件也能看见 `Bun`，于是「这个端点不该用 DOM」「这个页面不该用 Bun API」这类错误
 * 在包内永远不报，只等宿主构建期以 `Cannot find name` 的形式回敬。本仓 `system-post`
 * 等 full 包就是这么做的（后端 program `lib: [ESNext]`，前端交给宿主的 `vue-tsc`）。
 *
 * 两边的分界线是 `shared/api.ts`（浏览器侧 HTTP 适配器）与 `pages.ts`：
 * 后端 program include `shared/index.ts`，exclude `shared/api.ts` / `pages.ts` / `frontend/`。
 */
function tsconfigs(kind) {
  const isUI = kind === 'ui' || kind === 'ui-backend'
  const isBackend = kind === 'backend' || kind === 'ui-backend'
  const out = {}
  if (isBackend) {
    out['tsconfig.json'] = config({
      flags: BACKEND_COMPILER_FLAGS,
      types: '["bun"]',
      include: kind === 'backend' ? INCLUDE.backend : ['backend/**/*.ts', 'shared/index.ts', 'tests/**/*.ts'],
      exclude: kind === 'backend' ? ['node_modules', 'dist'] : ['node_modules', 'dist', 'shared/api.ts', 'frontend']
    })
  }
  if (isUI) {
    const file = isBackend ? 'tsconfig.ui.json' : 'tsconfig.json'
    out[file] = config({
      flags: UI_COMPILER_FLAGS,
      types: '["bun", "vite/client"]',
      include: isBackend
        ? ['shared/**/*.ts', 'frontend/**/*.ts', 'frontend/**/*.vue']
        : INCLUDE.ui,
      exclude: isBackend ? ['node_modules', 'dist', 'backend'] : ['node_modules', 'dist']
    })
  }
  if (!isUI && !isBackend) {
    // 纯 shared：没有装饰器、没有 DOM、没有 bun 全局。`types: []` 是**故意的** ——
    // 这个半边的全部价值是「Node / Bun / 浏览器三边都能 import」，漏进一个 `Bun` 全局
    // 就把它绑死在服务端了。
    out['tsconfig.json'] = config({ flags: null, types: '[]', include: INCLUDE.shared, exclude: ['node_modules', 'dist'] })
  }
  return out
}

function config({ flags, types, include, exclude }) {
  return [
    TS_HEADER,
    flags,
    '    "types": ' + types,
    '  },',
    '  "include": [' + include.map((entry) => '"' + entry + '"').join(', ') + '],',
    '  "exclude": [' + exclude.map((entry) => '"' + entry + '"').join(', ') + ']',
    '}',
    ''
  ]
    .filter((line) => line !== null)
    .join('\n')
}

/**
 * 包清单。字段顺序固定（diff 可读），`catalog:<组>` 指向根 `package.json` 的 `catalogs.<组>` ——
 * 版本只有一处真源，改版本是改一行 catalog，不是搜 101 个清单。
 */
function manifest(kind, { name, description, title }) {
  const isUI = kind === 'ui' || kind === 'ui-backend'
  const isBackend = kind === 'backend' || kind === 'ui-backend'
  const exports = {}
  // 页面目录本身就是契约（frontend/views 存在即页面包），所以不生成 pages.ts。
  // "." 指向前端入口，给「想直接 import 组件」的调用方一个稳定出口。
  if (isUI) Object.assign(exports, { '.': './frontend/index.ts' })
  if (kind === 'backend') Object.assign(exports, { '.': './backend/index.ts' })
  if (kind === 'shared') Object.assign(exports, { '.': './shared/index.ts' })
  if (isBackend) Object.assign(exports, { './backend': './backend/index.ts' })
  if (isUI) Object.assign(exports, { './frontend/*': './frontend/*' })
  Object.assign(exports, { './shared': './shared/index.ts' })
  if (isUI) Object.assign(exports, { './di': './shared/api.ts' })
  if (kind === 'ui-backend') Object.assign(exports, { './controllers': './backend/controllers.ts' })

  // 为什么 UI 半边用 `vue-tsc` 而不是 `tsc`：模板生成的 `index.vue` 里只有 `v-meta` 与
  // `<el-*>`，`tsc` 根本不读 `.vue`（不认识的扩展名直接跳过），于是「页面写错」在包内
  // 永远是绿的 —— 本仓不少 UI 包连 tsconfig 都没有，页面只能等宿主
  // `vue-tsc` 才发现。多一条 devDependency 换「新包一落地就自检」，值得。
  // `ui-backend` 两段：后端 program（`tsconfig.json`）用 `tsc`，前端 program（`tsconfig.ui.json`）用 `vue-tsc`。
  const scripts = {
    test: 'bun test tests',
    typecheck:
      kind === 'ui-backend'
        ? 'tsc --noEmit -p tsconfig.json && vue-tsc --noEmit -p tsconfig.ui.json'
        : kind === 'ui'
          ? 'vue-tsc --noEmit -p tsconfig.json'
          : 'tsc --noEmit -p tsconfig.json'
  }
  // 内包一律 `workspace:*`，外部包一律 `catalog:<组>` —— 这两条**不是风格**：
  //   * `scripts/feature-package-check/boundaries.mjs` 对 `@zjarlin/*` 的 peer 断言
  //     `version === 'workspace:*'`，写 `catalog:<组>` 直接判红（副本里实测过：78 条）。
  //   * 外部包的版本只有 catalogs 一处真源；写死 `^3.5.0` 正是迁移前多个包名
  //     出现多种写法的成因（`vue` 曾同时有 `^3.5.0` 与 `3.5.44`）。
  // 「最小」= 模板文件**真的 import 了**的那些，一条不多。判据不是「常见」，是本文件的
  // import 表：`tests/index.test.mjs` 有一条用例扫渲染结果的 `import … from '<裸包名>'`，
  // 与清单逐字比对（工具链依赖 `typescript` / `vue-tsc` / `@types/bun` 单列白名单）。
  // 所以这里多写一条会在用例里红，少写一条会让包内 `tsc` 报 TS2307。
  const dependencies = {}
  if (isBackend) {
    Object.assign(dependencies, {
      '@zjarlin/cordis-ext': 'workspace:*',
      '@zjarlin/tgm-ext': 'workspace:*',
      '@zjarlin/platform-http': 'workspace:*',
      '@zjarlin/platform-http-contract': 'workspace:*'
    })
  }
  const peerDependencies = {}
  if (isUI) {
    Object.assign(peerDependencies, {
      vue: 'catalog:peer',
      'element-plus': 'catalog:peer',
      // `shared/api.ts` 的 HTTP 适配器要这两个：`@zjarlin/http` 给 `HOST_REQUEST_CLIENT`，
      // `@zjarlin/cordis-ext` 给 `@Single` / `@inject`。放在 peer 而不是 dependencies：
      // 它们是**宿主**的运行时单例（同一个 token 只能有一份绑定），包自己装会造出第二份。
      '@zjarlin/http': 'workspace:*',
      '@zjarlin/cordis-ext': 'workspace:*',
      '@zjarlin/ui-kit': 'workspace:*'
    })
  }
  // devDependencies 里同时也放 `vue` / `element-plus`：peer 只声明「宿主提供」，
  // 而包内 `vue-tsc` 要真的把 `vue` 解析出来才能检查 SFC。精确版本取 frontend 目录，
  // 宿主兼容范围仍由 peer 目录表达。
  const devDependencies = { typescript: 'catalog:tooling' }
  if (isUI) Object.assign(devDependencies, { 'vue-tsc': 'catalog:tooling', vue: 'catalog:frontend', 'element-plus': 'catalog:frontend' })
  // `@types/bun` 给 `node:` 与 `Bun` 全局（`types: ["bun"]` 指的就是它）。
  if (isBackend) Object.assign(devDependencies, { '@types/bun': 'catalog:tooling' })

  const json = {
    name,
    version: '0.1.0',
    private: true,
    type: 'module',
    description,
    exports,
    scripts,
    ...(Object.keys(dependencies).length ? { dependencies } : {}),
    ...(Object.keys(peerDependencies).length ? { peerDependencies } : {}),
    ...(isUI
      ? {
          peerDependenciesMeta: Object.fromEntries(UI_PEERS.map((n) => [n, { optional: true }]))
        }
      : {}),
    devDependencies
  }
  void title
  return JSON.stringify(json, null, 2) + '\n'
}

/**
 * 渲染一份模板。返回 `{ 相对路径 → 内容 }`。
 *
 * `options` 必须齐：`name`（包名，含 scope）、`pascal`（类名前缀）、`kebab`（文件名前缀）、
 * `description`、`title`（菜单名）、`route`（`routeKey`，`/` 开头）、`slice`（页面切片目录）。
 * 缺一个就会在渲染期抛错 —— 留下半个 `__SLICE__` 目录比直接失败更难查。
 */
export function renderKind(kind, options) {
  if (!KINDS.includes(kind)) throw new Error(`未知 kind: ${kind}（可选 ${KINDS.join(' / ')}）`)
  const missing = REQUIRED.filter((key) => typeof options?.[key] !== 'string' || options[key].trim() === '')
  if (missing.length) throw new Error(`renderKind(${kind}) 缺少参数：${missing.join(', ')}`)
  const { pascal, kebab } = options

  const suffix = (text) =>
    text
      .replaceAll('__PASCAL__', pascal)
      .replaceAll('__KEBAB__', kebab)
      .replaceAll('__MODEL__', pascal)
      .replaceAll('__ROUTE__', options.route)
      .replaceAll('__TITLE__', options.title)
      .replaceAll('__DESCRIPTION__', options.description)
      .replaceAll('__SLICE__', options.slice)
      .replaceAll('__NAME__', options.name)

  const files = {
    'package.json': manifest(kind, options),
    ...tsconfigs(kind),
    'README.md': suffix(README),
    'shared/index.ts': suffix(SHARED_INDEX),
    'tests/contract.test.ts': suffix(SHARED_TEST)
  }

  if (kind === 'ui' || kind === 'ui-backend') {
    files['frontend/index.ts'] = suffix(FRONTEND_INDEX_TS)
    files[`frontend/views/${options.slice}/index.vue`] = suffix(VIEW_INDEX_VUE)
    files['shared/api.ts'] = suffix(SHARED_API)
  }
  if (kind === 'backend' || kind === 'ui-backend') {
    files[`backend/controller/${kebab}-controller.ts`] = suffix(BACKEND_CONTROLLER)
    files[`backend/service/${kebab}-service.ts`] = suffix(BACKEND_SERVICE)
    files[`backend/model/${kebab}-model.ts`] = suffix(BACKEND_MODEL)
    files['backend/index.ts'] = suffix(BACKEND_INDEX)
  }
  if (kind === 'ui-backend') files['backend/controllers.ts'] = suffix(BACKEND_CONTROLLERS)

  // 空目录补 `.gitkeep`：只补「一个文件都没有」的，避免给 `shared/` 造出一只没人引用的文件。
  const occupied = new Set(Object.keys(files).map((file) => file.split('/').slice(0, -1).join('/')))
  for (const dir of DIRS[kind]) {
    const nested = [...occupied].some((parent) => parent === dir || parent.startsWith(`${dir}/`))
    if (!nested) files[`${dir}/.gitkeep`] = ''
  }

  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
}

/** 渲染结果里不允许残留任何占位符；CLI 在写盘前必须过这一关。 */
export function placeholdersIn(files) {
  const hits = []
  for (const [file, content] of Object.entries(files)) {
    for (const token of PLACEHOLDERS) {
      if (file.includes(token) || content.includes(token)) hits.push(`${file}: ${token}`)
    }
    // `__PASCAL__` / `__KEBAB__` / `__MODEL__` 不在 PLACEHOLDERS 里（它们由 namespace 参数化），
    // 但漏替换同样会把模板塞进源码，所以一并检查。
    for (const token of ['__PASCAL__', '__KEBAB__', '__MODEL__']) {
      if (file.includes(token) || content.includes(token)) hits.push(`${file}: ${token}`)
    }
  }
  return hits
}

export { DIRS }
