# ui-foundation Agent 使用指南

`@zjarlin/ui-foundation` 是 studio 的**通用 UI 底座**：类型判断、id/JSON/分页、
颜色与 CSS 变量、时间格式化、Blob 下载与图标文件校验、控制台着色、`propTypes`/`getSlot`、
五个跨功能包通用的枚举，以及 Table/Form/Crud 的类型契约。

它不是 Cordis 服务，没有生命周期；不是组件库，不产出任何像素。

## 一条判据决定代码放哪

> **这段逻辑属于「任何界面都可能用到的常识」，还是某个组件的实现细节？**

- 常识（`isString`、`formatDate`、`pageTotal`、`EntityId`）→ 本包。
- 实现细节（表格怎么渲染、弹窗怎么定位、上传怎么拿 `File`）→ `@zjarlin/ui-kit` 的组件目录。
- 需要宿主注入（`apiBase`、会话、字典缓存、配置中心）→ 留在 `ui-kit` 的 `utils/port` 侧，
  因为那是**端口**，宿主不注入就跑不起来。

## 职责边界

- **只有 `frontend/` 半边**：没有 `backend/`、没有 `shared/`、没有 `pages.ts`、没有 Cordis 插件。
- **不 import 宿主**：没有 `@/`（`ui/src`）、没有 `@ui-kit/*`。
- **workspace 依赖只有一条，且它必须零依赖**：`@zjarlin/scalar-kit`。目前只有
  `value/id.ts` 用它（编号判据 `integerTextOrUndefined`，本包只留 `toIntText` 这个名字）。
  允许的理由：它零运行期依赖、Node/Bun/浏览器三边都能 import，进来不会把 vue/dayjs 带进来。
  除此之外**不许** import 别的 `@zjarlin/*`；判断某段逻辑该不该进来，先问它是不是「与领域无关的
  值归一」—— 是就住 `scalar-kit`，本包只做薄别名，不要在这里再抄一份判据。
- **运行期依赖只有五个可选 peer**：
  - `vue` —— 只有 `import type { CSSProperties }` / `import type { Slots }`；
  - `vue-types` —— 只被 `vue/propTypes.ts` 用；
  - `dayjs` —— 只被 `time/format-time.ts` 用；
  - `element-plus` —— 只被 `time/format-time.ts` 的 `import type { TableColumnCtx }` 用；
  - `pinyin-pro` —— 只被 `value/name-identifier.ts` 用（155 KB 词典，见下条）。
  五个全标 `optional`：只用 `pageTotal` 的后端包不该因为装不上 vue 而失败。
- **拼音词典只在一个文件里**：`value/name-identifier.ts` 是**全仓唯一的拼音切词处**，
  `identifier.ts` 只负责拼装（零依赖）。要用「名称 → 标识」就 import `value/name-identifier`，
  不要各自 `import { pinyin } from 'pinyin-pro'` —— 手写字符表或换一套切词规则会生成
  **另一个标识**，而标识一旦落库就不能改。
- **不产出组件、不含 CSS**：`style/css.ts` 只往元素上写 CSS 变量，不定义样式表。

## 分组与入口

| 组 | 直接引用 | barrel |
| --- | --- | --- |
| 值语义 | `@zjarlin/ui-foundation/value/{is,json,blob,id,paging,identifier,permission}` | `@zjarlin/ui-foundation/value` |
| 名称 → 标识 | `@zjarlin/ui-foundation/value/name-identifier`（**必带拼音词典**，业务包唯一入口） | — |
| 样式与视觉 | `@zjarlin/ui-foundation/style/{css,color,design,insecure-asset}` | `@zjarlin/ui-foundation/style` |
| 时间 | `@zjarlin/ui-foundation/time/format-time` | `@zjarlin/ui-foundation/time` |
| 文件 | `@zjarlin/ui-foundation/file/{download,logoFile}` | `@zjarlin/ui-foundation/file` |
| Vue 辅助 | `@zjarlin/ui-foundation/vue/{tsxHelper,propTypes}` | `@zjarlin/ui-foundation/vue` |
| 枚举 | `@zjarlin/ui-foundation/enum/constants` | `@zjarlin/ui-foundation/enum` |
| 类型 | `@zjarlin/ui-foundation/types/{schema,crud,api}` | `@zjarlin/ui-foundation/types` |

**取单个符号写精确子路径**，一次拿同组多个才用 barrel。理由：`value` 这个 barrel 会把
`is.ts`（118 行）与 `paging.ts`（20 行）打进同一个依赖边，页面只需要 `pageTotal` 时
看不出它其实还依赖了 `isWindow` 那批 DOM 判断。

## 别名与 tsconfig（漏一处就是静默 404）

这批文件迁移前被 93 个文件的说明符引用（改完全仓 118 个源文件引用新包名），跨宿主、跨包、跨脚本，**四处**必须同时登记：

| 文件 | 条目 |
| --- | --- |
| `ui/vite.config.ts` | `@zjarlin/ui-foundation/types`（精确，指 `frontend/types/index.ts`）+ `@zjarlin/ui-foundation`（指 `frontend/`） |
| `ui/tsconfig.json` | `"@zjarlin/ui-foundation/types"` 与 `"@zjarlin/ui-foundation/*"` |
| `studio/tsconfig.json` | 同上，基准换成 `packages/...` |
| `studio/scripts/feature-package-check/aliases.mjs` | `DEFAULT_ALIASES` 与 `PACKAGE_PROVIDERS` 各两条 |

**`types` 的四个文件必须逐个列进 `exports`**：Node 的 ESM 模式匹配（`./types/*`）
要求说明符自带扩展名才命中，`@zjarlin/ui-foundation/types/api` 用裸模式会 `MODULE_NOT_FOUND`
（Bun / Vite / tsc 能自己补 `.ts`，Node 不会）。实测：只写 `./types/*` 时 `require.resolve` 失败，
补上 `./types/{schema,crud,api}` 三条后四条路径全部可解析。

精确条目必须排在通配之前：`@zjarlin/ui-foundation/types` 落到通配会被拼成 `frontend/types`，
Vite 解析目录时行为依赖 `index.ts` 的隐式约定，tsc 则直接报「找不到模块」。门禁
`feature-package-check` 用的是「逐后缀试文件」，它能自己猜到 `types/index.ts`，
但裁剪这个差别正是「门禁绿了而宿主 404」的来源，所以两边写同一张表。

`studio/scripts/page-symbols/adapt.mjs` 里还有两处**硬编码仓库路径**指向
`.../ui-foundation/frontend/file/download.ts`（图元适配时改写 `download0` 的函数体）。
改了文件名或分组目录，这两处必须同步，否则「页面图元导出源码」会静默跳过宿主文件保存桥。

## 声明依赖

消费方必须在 `package.json` 里声明，否则换宿主装不起来（门禁规则 3）：

```json
{
  "peerDependencies": {
    "@zjarlin/ui-foundation": "workspace:*"
  },
  "peerDependenciesMeta": {
    "@zjarlin/ui-foundation": { "optional": true }
  }
}
```

宿主 `ui/package.json` 用 `file:` 形式：`"@zjarlin/ui-foundation": "file:../studio/packages/common/components/ui-foundation"`。

## 与 ui-kit 的分工（迁移时最容易搞错的一条）

下面四项**故意留在 `@zjarlin/ui-kit`**，不要「顺手」搬过来：

| 留在 ui-kit | 判据 |
| --- | --- |
| `utils/file-path.ts` | `resolveApiFileUrl` 要拼宿主注入的运行期 `apiBase` |
| `utils/devtools.ts` | 读配置中心 `infra_config.devtools` + 判超级管理员角色 |
| `utils/permission.ts` | `checkRole` / `checkPermi` 读 `system-auth` 的响应式会话 |
| `utils/dict.ts` | `setDictMap` 是 `system-dict` 的 Cordis 插件写、别的包读的共享状态 |

同样留下的还有 `frontend/types/*.d.ts`（`auto-imports` / `global` / `cordis-host` /
`router-meta` / `vue-shims`）：它们是**全局声明增强**，只由宿主 `include`，
和 ui-kit 一起才有意义（`router-meta.d.ts` 增强的是 `vue-router` 的 `RouteMeta`）。

## 两个 `jsonParse` 不能合并

| | `value/json.ts` 的 `jsonParse` | `@zjarlin/json-kit` 的 `parseJsonText` |
| --- | --- | --- |
| 非法 JSON | 原样返回字符串 | 抛 `JSON 数据格式非法` |
| 场景 | 表单/画布配置「可能是 JSON 也可能是纯文本」 | 后端下发的协议文本，坏了必须报 |

互换任何一份都会造成真实事故：宽松换严格 → 存过纯文本的配置一读就抛；
严格换宽松 → 协议损坏静默通过。`value/json.ts` 的注释里也写着这条。

## 验证

```bash
# 包内
cd studio/packages/common/components/ui-foundation
bun run test          # node --test 'tests/**/*.test.mjs'  → 4 文件 / 14 用例
bun run typecheck     # tsc --noEmit -p tsconfig.json      → 独立 program

# studio 根
cd studio && bun run test:ui-foundation

# 消费方回归（两个宿主 program 都要跑）
cd ui && ./node_modules/.bin/vue-tsc --noEmit
cd ui && ./node_modules/.bin/vue-tsc --noEmit -p tsconfig.pages.json
```

`tsconfig.json` 是**独立 program**（`include: ["frontend/**/*.ts", "frontend/**/*.tsx"]`）。
不要把它并回宿主 `include`：这批函数以前就是被宿主顺带检查的，结果改了签名要等
`vue-tsc` 才发现，报错位置还指向调用方页面而不是被改的库。

`frontend/types/` 里的 `index.ts` / `schema.ts` / `crud.ts` / `api.ts` 是**普通模块**（不是 `.d.ts`），
所以它们可以进 program；与 ui-kit 那些 `declare module` 增强不同，这里没有模块身份问题。

## 不能做的事

- 不要让 `element-plus` 从 `import type` 变成运行期 import：`system-file/shared/api.ts`
  这类后端文件引用本包的类型，一旦有运行期依赖，Node 侧就会去加载整套 UI 运行时。
- 不要在页面或功能包里再写一份 `formatDate` / `pageTotal` / `isString` / `formatStorageObjectPath`。
- 不要把业务枚举放进 `enum/constants.ts`：这里只有跨功能包通用的五个
  （`CommonStatusEnum` 50 处、`InfraApiErrorLogProcessStatusEnum` 8、其余三个各 5）。
  某个功能自己的枚举留在自己的 `shared/`。
- 不要新增「杂项」目录（`misc/`、`helpers/`）：新职责先判定属于哪个组；
  判定不出来通常说明它是某个组件包的实现细节，不该在这里。
- 不要把 `page.css` 之类样式表搬来：本包没有 CSS，样式归属 ui-kit 的 `styles/` 与宿主。
