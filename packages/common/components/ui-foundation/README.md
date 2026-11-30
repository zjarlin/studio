# @zjarlin/ui-foundation

通用 UI 底座：**与业务无关、与组件像素无关**的纯函数、类型与少量 Vue 辅助。
它回答的是「这段逻辑属于任何界面都可能用到的常识，还是某个组件的实现细节」——
前者在这里，后者留在 [`@zjarlin/ui-kit`](../../ui-kit/README.md)。

## 为什么单独成包

这批文件原先住在 `@zjarlin/ui-kit/frontend/utils/*` 与 `frontend/types/*`，迁移前被 93 个文件的说明符引用（HEAD 实测）。
放在组件库里有三个具体问题：

- **依赖方向错位**：`system-file/shared/api.ts` 只要 `EntityId` / `PageResult` 两个类型，
  却被迫依赖整个组件库（连带 28 条 peer）。后端 `di.ts` 引用 `element-plus` 的 peer 清单，
  在换宿主时就是「装不上」而不是「用不到」。
- **测试无处可放**：`css.test.mjs` / `logger.test.mjs` / `logoFile.test.mjs` / `paging.test.mjs`
  测的全是纯函数，却和 `session.test.mjs` 这类跑 Cordis 容器的用例混在一个 `tests/` 里，
  单独跑一遍要付整包的代价。
- **改动面看不出来**：改 `format-time.ts`（43 处引用）与改 `Table.vue`（1 处）在
  `git log` 里长得一样，评审无法按「影响面」分级。

因此按仓库约定落成 `packages/common/components/ui-foundation`：
按职责分组（`value` / `style` / `time` / `file` / `log` / `vue` / `enum` / `types`）、
每个组一个 barrel、每个文件一个精确 `exports` 子路径。

## 目录与职责

| 组 | 文件 | 行 | 内容 |
| --- | --- | --- | --- |
| `value/` | `is.ts` | 118 | `is` / `isDef` / `isEmpty` / `isNumber` / `isString` / `isArray` / `isUrl` / `isClient`… 全套类型判断与断言 |
| | `json.ts` | 11 | `jsonParse`：**宽松**语义，解析失败原样返回字符串 |
| | `blob.ts` | 18 | `dataURLtoBlob` |
| | `id.ts` | 4 | `generateUUID` |
| | `paging.ts` | 20 | `pageTotal`：后端字符串 `total` 收敛成合法 `number` |
| | `identifier.ts` | 84 | 零依赖的标识拼装：`identifierFromTokens` / `clampIdentifier` / `uniqueIdentifier` / `IDENTIFIER_MAX_LENGTH`（camelCase、数字前缀补 `_`、去重加序号） |
| | `name-identifier.ts` | 46 | 名称 → 标识：`pinyinTokens` / `identifierFromName` / `uniqueIdentifierFromName`。**全仓唯一的拼音切词处**，`设备模型` → `sheBeiMoXing`；依赖可选 peer `pinyin-pro` |
| `style/` | `css.ts` | 28 | `setCssVar`、`humpToUnderline`、`underlineToHump`（主题字段名 ↔ CSS 变量名） |
| | `color.ts` | 216 | 十六进制/RGB/HSL 换算、`mix`、`isHexColor` |
| | `design.ts` | 28 | `getPrefixCls`、`useDesign`、`configureDesignVariables`（类名前缀命名空间） |
| | `insecure-asset.ts` | 17 | `isInsecureAssetUrl`：HTTPS 页面里的明文 http 子资源拦截 |
| `time/` | `format-time.ts` | 397 | `formatDate` / `formatTime` / `formatPast` / `dateFormatter` / `fileSizeFormatter` / 区间快捷项… |
| `file/` | `download.ts` | 100 | 默认导出 `download(blob, fileName, mimeType)` 与 excel/word/zip/html/markdown/json 便捷入口 |
| | `logoFile.ts` | 100 | `readLogoFile` / `logoFileAccept` / `LogoFileError`（≤1 MB、白名单扩展名、解码校验） |
| `log/` | `logger.ts` | 50 | `typeColor` / `pretty` / `prettyPrimary`：控制台分组与着色 |
| `vue/` | `tsxHelper.ts` | 17 | `getSlot`：把 `slots.default?.()` 收成数组 |
| | `propTypes.ts` | 25 | `propTypes`：`vue-types` 工厂 + `style` 校验器 |
| `enum/` | `constants.ts` | 63 | 5 个通用枚举：`CommonStatusEnum` / `SystemMenuTypeEnum` / `SystemDataScopeEnum` / `SystemUserSocialTypeEnum` / `InfraApiErrorLogProcessStatusEnum` |
| `types/` | `schema.ts` | 160 | `Recordable` / `TableColumn` / `FormSchema` / `FormExpose` / `ComponentName`… |
| | `crud.ts` | 58 | `CrudSchema` / `CrudSchemasOptions` 等表格+表单联合描述 |
| | `api.ts` | 16 | `EntityId` / `PageResult<T>`：平台分页与主键契约 |

每组的 `index.ts` 只是 barrel：一次拿同组多个符号时用它，取单个文件时仍写精确子路径
（`@zjarlin/ui-foundation/value/paging`），这样「谁用了哪个文件」在 import 头里就是明确的。

## 最小使用

```ts
// 单个函数：精确到文件，评审时一眼看出影响面。
import { pageTotal } from '@zjarlin/ui-foundation/value/paging'
import { formatDate, dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'

// 整组：一次拿多个同组符号。
import { isEmpty, isString, isArray } from '@zjarlin/ui-foundation/value'

// 类型：`types` 是目录入口；三个文件也各自开放（Node 的 exports 模式匹配不带扩展名，
// 所以 `types/{schema,crud,api}` 是逐条列出的，不是通配猜出来的）。
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
import type { EntityId } from '@zjarlin/ui-foundation/types/api'
import type { FormSchema, FormExpose } from '@zjarlin/ui-foundation/types'
```

后端与 `shared/` 半边同样能引用（纯类型零运行时）：

```ts
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
```

## 与旧路径对照

| 旧 | 新 |
| --- | --- |
| `@ui-kit/utils/is` | `@zjarlin/ui-foundation/value/is` |
| `@ui-kit/utils/json` | `@zjarlin/ui-foundation/value/json` |
| `@ui-kit/utils/blob` | `@zjarlin/ui-foundation/value/blob` |
| `@ui-kit/utils/id` | `@zjarlin/ui-foundation/value/id` |
| `@ui-kit/utils/paging` | `@zjarlin/ui-foundation/value/paging` |
| `@ui-kit/utils/css` | `@zjarlin/ui-foundation/style/css` |
| `@ui-kit/utils/color` | `@zjarlin/ui-foundation/style/color` |
| `@ui-kit/utils/design` | `@zjarlin/ui-foundation/style/design` |
| `@ui-kit/utils/insecure-asset` | `@zjarlin/ui-foundation/style/insecure-asset` |
| `@ui-kit/utils/format-time` | `@zjarlin/ui-foundation/time/format-time` |
| `@ui-kit/utils/download` | `@zjarlin/ui-foundation/file/download` |
| `@ui-kit/utils/logoFile` | `@zjarlin/ui-foundation/file/logoFile` |
| `@ui-kit/utils/logger` | `@zjarlin/ui-foundation/log/logger` |
| `@ui-kit/utils/tsxHelper` | `@zjarlin/ui-foundation/vue/tsxHelper` |
| `@ui-kit/utils/propTypes` | `@zjarlin/ui-foundation/vue/propTypes` |
| `@ui-kit/utils/constants` | `@zjarlin/ui-foundation/enum/constants` |
| `@ui-kit/types` | `@zjarlin/ui-foundation/types` |
| `@ui-kit/types/api` | `@zjarlin/ui-foundation/types/api` |

**留在 ui-kit 的四个 utils 不是漏搬**，它们属于「端口/宿主桥」而不是「纯常识」：

| 留在 ui-kit | 为什么不能搬 |
| --- | --- |
| `utils/file-path.ts` | 依赖宿主注入的 `apiBase`（`resolveApiFileUrl` 要拼运行期地址） |
| `utils/devtools.ts` | 读配置中心的 `infra_config.devtools` 段并判超级管理员角色，是 Cordis 侧的判定 |
| `utils/permission.ts` | 权限判定读宿主 `system-auth` 的响应式会话，`checkRole` / `checkPermi` 是端口实现 |
| `utils/dict.ts` | 字典缓存由 `system-dict` 的 Cordis 插件写入，`setDictMap` 是跨包共享状态 |

`frontend/types/*.d.ts`（`auto-imports` / `global` / `cordis-host` / `router-meta` / `vue-shims`）
同样留在 ui-kit：那些是**全局声明增强**，只由宿主 `include`，与组件同层才有意义。

## 边界

- **不 import 宿主模块**：没有 `@/`、没有 `@ui-kit/*`、没有 Cordis 容器。
- **不产出组件、不含 CSS**：`style/css.ts` 只写 CSS 变量，不定义样式表。
- **不引 Cordis**：没有 `ctx`、没有 `provide`、没有生命周期。
- **运行时依赖只有 5 个可选 peer**：`vue`（只有 `import type`）、`vue-types`（`propTypes`）、
  `dayjs`（`format-time`）、`element-plus`（`format-time` 里只有 `import type { TableColumnCtx }`）、
  `pinyin-pro`（只有 `value/name-identifier.ts` 用，155 KB 词典）。
  五个全标 `optional`：只用 `pageTotal` 的后端包不该因为装不上 vue 或拼音词典而失败。

## 两个不可合并的 `jsonParse`

`@zjarlin/json-kit` 的 `parseJsonText` 与这里 `value/json.ts` 的 `jsonParse` **语义相反，不要合并**：

| | `jsonParse`（本包） | `parseJsonText`（`json-kit`） |
| --- | --- | --- |
| 输入不是合法 JSON | 原样返回字符串 | 抛错 |
| 用途 | 表单/画布配置里「可能是 JSON 也可能是普通文本」的字段 | 后端下发的协议文本，坏了必须报 |

把宽松的那份换成严格版，会让「用户存了纯文本的配置」在读取时直接抛异常；
把严格的那份换成宽松版，会让协议损坏静默通过。

## 验证

```bash
# 包内（node 22+ 直接跑 .mjs + .ts，不需要构建）
cd studio/packages/common/components/ui-foundation && node --test "tests/*.test.mjs"  # 6 个文件 / 28 条用例
cd studio/packages/common/components/ui-foundation && bun run typecheck               # 独立 program，不借宿主 include

# 或在 studio 根统一跑
cd studio && bun run test:ui-foundation

# 消费方回归（宿主两个 program）
cd ui && ./node_modules/.bin/vue-tsc --noEmit
cd ui && ./node_modules/.bin/vue-tsc --noEmit -p tsconfig.pages.json
```

`typecheck` 是独立 program 而不是靠宿主 include 顺带过一遍：这批函数以前在
`ui/tsconfig.json` 里被 `include` 到宿主的 program 中，改了签名要等宿主 typecheck 才发现，
而且报错位置会指向「页面代码」而不是「被改的库」。

## 不能做的事

- 不要把 ui-kit 的组件依赖引进来（`element-plus` 只允许 `import type`）：一旦有运行期 import，
  `system-file/shared/api.ts` 就会在 Node 侧加载整套 UI 运行时。
- 不要在页面里再抄一份 `formatDate` / `pageTotal` / `isString`：两份副本会立刻漂移，
  而且「谁真的依赖底座」在 import 头里就看不出来了。
- 不要把业务枚举塞进 `enum/constants.ts`：这里只放跨功能包通用的五个，
  某个功能自己的枚举留在自己的 `shared/`。
- 不要新增「顺手工具」目录：新职责先想清楚属于哪个组，组不存在就说明它大概率属于某个组件包。
