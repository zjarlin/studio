# scalar-kit Agent 使用指南

`@zjarlin/scalar-kit` 是 studio 的**标量归一底座**：把驱动交回的原始值（`unknown`）转成协议要的
`string` / `number` / `boolean`，并把三种「没值」口径**显式命名**成三个函数。它是纯函数集合，
不是 Cordis 服务，没有生命周期，也没有任何 I/O。

## 职责边界

- **只有 `shared/` 半边**：零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
  没有 `backend/`、没有 `frontend/`、没有 `pages.ts`、没有 Vue 组件。
- **只管「值 → 值」**：不做校验文案、不抛业务错误码、不认字段类型。带标签的断言
  （`requiredInteger` / `requiredText` / `nullableSafeInteger`）只用调用方给的 `label` 拼一句话，
  要不要把它翻成 `400` 由调用方决定。
- **不做 JSON**：`parseJsonText` / `isJsonObject` / `stripJsonDirectives` 在 `@zjarlin/json-kit`
  （它有自己的严格/宽松两套语义），不要搬进来。
- **不做时间**：`timestamp` / `date` / `time` 的方言归一在 `@zjarlin/date-kit`，本包不认 `Date`。
- **不认表、租户、权限、字段类型**：函数只拿到一个值和一个（可选的）领域标签，不知道它来自哪张表、
  哪个租户、是不是 `status` 列。

## 三种「没值」口径不能合并（这是本包存在的理由）

`optionalText` / `intOf` / `boolOf` 这组函数在仓里有 **14 份**实现（本包文件头的实测口径），
名字相同、行为却分三种：

| 口径 | 行为 | 典型实现处 |
| --- | --- | --- |
| 「写 `null`」 | `null` / `undefined` → `null` | `entity-model` 的 `codec.ts`、`system-foundation/rows.ts`、`system-file/rows.ts` |
| 「键缺失」 | `null` / `undefined` → `undefined`（调用方据此省略整个键） | `system-api/legacy-rows.ts`、`scada-asset` 的 `optionalTextOf` |
| 「trim 后判空」 | 空串与纯空白也算「没给」 | `system-runtime-crud`、`system-user` 的 `trimmedOrNull` |

把三种统一成一种，就会有一侧的响应多出一个 `"remark": null` 或丢掉一个 `"name"` 键 ——
而宿主前端按 `??` 兜底的分支会静默走错，类型检查全绿。所以本包**不为「统一」提供一个带开关的函数**，
而是给三个口径三个名字，调用方按契约挑一个。

按名字数（`git grep` 在 HEAD 上）：`optionalText` 6、`optionalTextOf` 6、`trimmedOrNull` 3、
`boolOf` 6、`intOf` 9、`longText` 3。签名不同的变体（`optionalText(body, field)`、
`optionalTextOf(query, name)`）属于**取参**而不是归一，留在各自的控制器里。

## 三个「不要」（都是实测）

1. **`boolean` 不要用 `Boolean(value)`。** sql.js 交回 `0` / `1` 的**数字**，
   `Boolean(0)` 是 `false` 但 `Boolean('0')` 是 `true`（历史夹具里还有 `'t'` / `'f'`）。
   `boolOf` 认这三种形状，`Boolean()` 只认其中一种。
2. **`number` 不要用 `Number(value)` 直接收。** 19 位雪花号经 `Number()` 会舍成同一个 double
   （`2123782952679591936` → `2123782952679592000`）。编号必须走字符串（`longText`）；
   只有**真的是整数列**的地方才用 `intOf`，它拒收超出安全范围的值。
3. **`string` 不要用模板串。** `String(undefined)` 是 `'undefined'`，那串会原样进库。
   `optionalText` / `trimmedOrNull` 把「没给」与「空串」区分开。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./shared`，都指向 `shared/index.ts`。
- 运行期依赖：**无**。`typescript` 只在 `devDependencies`，供 `bun run typecheck` 使用。
- 仓库内消费一律写包名：`import { optionalText } from '@zjarlin/scalar-kit/shared'`。
  不要写跨包深层相对路径，也不要在功能文件里再抄一份 `optionalText` / `boolOf`。
- 别名已登记在两处，新增入口要同步：`studio/scripts/feature-package-check/aliases.mjs`
  与宿主 `ui/vite.config.ts` 的 `resolve.alias`；`ui/package.json` 与 `backend-ts/package.json`
  也已声明依赖。**2026-11 起仓内已有 import 点**（`entity-model` / `system-api` / `system-foundation`
  等 10 个包，另有 2026-12 追加的 `ui-foundation` 与 4 个 IoT/系统包，见下文「真实消费入口」），
  这张清单是历史记录、不是现状断言 —— 迁移仍按包逐个进行，不要一次性全改。

## 公共 API

| 导出 | 口径 | 说明 |
| --- | --- | --- |
| `optionalText(value)` | 写 `null` | `null` / `undefined` → `null`，其余 `String(value)`；**保留空串**（空串是「用户清空了」） |
| `optionalTextOrUndefined(value)` | 键缺失 | `null` / `undefined` → `undefined`，其余 `String(value)` |
| `textOf(value)` | 非空列兜底 | `null` / `undefined` → `''`（`NOT NULL` 列上老数据/右连接漏值时不 500） |
| `trimmedOrNull(value)` | trim 后判空 | `null` / `undefined` / `''` / 纯空白 → `null`，其余 trim 后返回；Kotlin `optionalTrim()?.let { … }` |
| `trimmedTextOrUndefined(value)` | trim 后判空 + 键缺失 | 同 `trimmedOrNull` 的判据，但「没给」表示成 `undefined`（旧协议「没值不出现键」的形状） |
| `intOf(value)` | 宽容整数 | `toInt()` 语义：`Math.trunc` 截断，非有限值 → `null`；**不拒收越界值** |
| `intOrUndefined(value)` | 键缺失整数 | 同 `intOf`，但「没值」是 `undefined` |
| `longText(value)` | 十进制字符串 | `bigint` 列用；`number` 走到这里说明 SQL 层漏了 `cast(... as text)`，越界**抛** |
| `integerTextOrUndefined(value)` | 键缺失（加严） | `null` / `undefined` / **非整数字面量**（`''`、`'1.0'`、`' 1'`、`'runtime-resource:x'`）→ `undefined`；`number` 是整数且越界**抛**（同 `longText`；`1.5` / `NaN` 回 `undefined`）；**只判形态、不归一**（`'007'` 原样返回） |
| `boolOf(value)` | 布尔（缺失当 false） | 认 `boolean` / `0`-`1` 数字 / `'t'` `'true'` `'1'` 文本；`null` 当 `false` |
| `boolOr(value, fallback)` | 布尔（缺失用领域兜底） | 同 `boolOf`，但 `null` / `undefined` → 调用方给的 `fallback`（`visible` / `keepAlive` 这类老表的语义是「NULL 意味着启用」） |
| `boolOrNull(value)` | 布尔（可缺失） | 同 `boolOf`，但 `null` / `undefined` → `null`（NULL 与 false 必须能区分） |
| `nullableSafeInteger(value, label)` | 可空但精确 | 没值 → `null`；有值但不是安全整数 → 抛 `${label}非法` |
| `requiredInteger(value, label)` | 必填整数 | 读不到 → 抛 `${label}缺失`；读得到走 `intOf`（截断） |
| `requiredText(value, label)` | 必填文本 | `null` / `undefined` → 抛 `${label}缺失`；其余**不 trim** |
| `safeIntegerOf(value)` | 精确整数 | 拒收小数与越界值 → `null`；给分页游标、版本号用 |

三条边界值得记住：

- **`intOf` 与 `safeIntegerOf` 分工不同**：前者是 Kotlin `toInt()`（宽容、截断、坏值回 `null`），
  后者要求「要么没有、要么精确」（`1.5` 与 `2123782952679591936` 都回 `null`）。
- **`requiredText` 不 trim**：`password` 那类列的内容是口令的一部分，trim 会让人「用正确的口令登录不上」。
  要清空可选字段用 `trimmedOrNull`。
- **坏值要抛而不是回 `null`**（`longText` / `nullableSafeInteger`）：「数据库返回了非法整数」意味着
  投影或方言出了结构性问题（把 `bigint` 当 `number` 读、列错位），静默回 `null` 会让它变成
  「这一列为空」，而那种丢失在生产里查不出来。`label` 是调用方的领域词，文案由调用方给，本包不猜。

## 最小使用

```ts
import {
  boolOf,
  intOf,
  longText,
  optionalText,
  optionalTextOrUndefined,
  trimmedOrNull,
} from '@zjarlin/scalar-kit/shared'

// 写侧：空串与 null 的语义不同，remark 用「写 null」口径保留空串。
const remark = optionalText(body.remark)

// 写侧：表单里删干净必须真的写回 NULL，不留空格串。
const displayName = trimmedOrNull(body.displayName)

// 读侧：旧协议要求「没值就不出现这个键」。
const row = {
  id: longText(raw.id),                       // 编号走字符串，绝不 Number()
  ...(optionalTextOrUndefined(raw.name) === undefined
    ? {}
    : { name: optionalTextOrUndefined(raw.name) }),
  sort: intOf(raw.sort),
  enabled: boolOf(raw.enabled),               // 0 / 1 / 't' / 'true' / '1' 都认
}
```

## 生命周期与错误

- 无状态、无生命周期、无连接、无缓存：任何时刻都可以在任意边调用。
- **大部分函数不抛**：缺值与坏形状回 `null` / `undefined` / `''` / `false`，读侧一条脏行不该 500。
- **三个函数按契约抛**：`longText`（越界数字）、`nullableSafeInteger`（有值但不精确）、
  `requiredInteger` / `requiredText`（必填缺失）。它们抛的是普通 `Error`，翻不翻成 400 由调用方决定。
- 全部函数**不修改入参**。

## 真实消费入口

仓内消费点（2026-11 收口后，共 10 个包）：`system-api` 的 `legacy-rows`（`optionalText` / `optionalInt` / `boolOf`）、
`system-auth` 的 `database-repository`（`trimmedTextOrUndefined` / `trimmedOrNull` / `boolOr` / `safeIntegerOf`）、
`system-foundation` 的 `rows`、`system-user` 的 `user-write` / `role-write` / `role-read` / `service` /
`menu-overrides`、`system-message` 的 `message-dictionary`、`system-logger` 的 `logger-page`、
`system-runtime-crud` 的 `database-runtime`、`system-sms` 的 `sms-service`、`scada-asset` 的
`asset-repository` / `page-repository` / `runtime-repository` / `asset-flow` / `asset-variable-table`，
以及 `entity-model` 的 `codec`（同名薄导出，40 个使用方的 import 不动）。

`system-auth` 的 `optionalInteger` 是**有意保留的一层薄包装**：判据走本包的 `safeIntegerOf`，
文案仍是本域的「数据库返回了非法整数」（`nullableSafeInteger` 拼出来会是「…非法非法」）。
同理 `system-user` 的 `nullableBoolean` 保留本地实现：它要把「认不出的文本」与 `NULL` 都回
`null`，而 `boolOr`/`boolOrNull` 会把它当 `false`。

2026-12 的全仓清点追加两处：

- `ui-foundation/value/id.ts`：`toIntText` 改成 `integerTextOrUndefined` 的薄别名 ——
  「编号是不是十进制整数」这条判据不再在 UI 侧另存一份正则。
- `iot-alert` / `iot-device` / `system-file` / `system-mail`：与 `textOf` / `optionalText`
  **逐字相同**的本地实现已删掉，改成同名薄导出（`const textOf = optionalTextOf`）。
  清点时其余 49 处同名函数**故意没动**：它们是取参包装（`optionalText(body, field)`）、
  带业务文案的断言（`throw platformError('validation', '请求参数 X 不能为空')`）、
  三态布尔（缺值要区分 `null` 与 `false`）、严格文本（只认 `string`，不 `String()` 数字）
  与 `numberOf` 家族的方言解析，替换会改契约而不是去重。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 驱动交回的 `string` / `number` / `boolean` 归一 | 本包 | 三个「没值」口径各有名字 |
| `timestamp` / `date` / `time` 的方言归一 | `@zjarlin/date-kit` | 时间有占位日期与墙钟语义，不是一个 `String()` 能覆盖的 |
| JSON 文本解析、指令键剥离 | `@zjarlin/json-kit` | 严格/宽松两套语义自成一包 |
| 「编号必须 `cast(... as text)`」的 SQL 侧纪律 | `entity-model` 的 `column.ts` | 本包只承接投影之后的值 |
| 字段必填的业务报错 | 调用点（控制器 / 资源定义） | 文案带业务字段名，属于领域 |

## 验证

```bash
cd studio/packages/common/infra/scalar-kit && bun run test        # node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/scalar-kit && bun run typecheck   # tsc --noEmit -p tsconfig.json

# 或在 studio 根统一跑
cd studio && bun run test:scalar-kit
```

当前 23 条用例，逐条钉住三种口径与两个组合口径（前 16 条）、Java 整数判据（6 条）与新加的加严变体（1 条）：`optionalText` 保留空串、`optionalTextOrUndefined` 不产出 `null`、
`textOf` 兜底成 `''`、`trimmedOrNull` 把纯空白清成 `NULL`、`intOf` 的 `toInt()` 截断、
`longText` 对越界数字抛 `/cast/`（并留了「雪花号经 `Number()` 会舍」的对照）、
`boolOf('0')` 是 `false` 而 `Boolean('0')` 是 `true`、`boolOrNull` 区分 NULL 与 false、
`nullableSafeInteger` 的 `${label}非法`、`requiredInteger` / `requiredText` 的 `${label}缺失`
与「不 trim」、`safeIntegerOf` 拒收小数与越界、`trimmedTextOrUndefined` 的 trim + 键缺失、
`boolOr` 的领域兜底只在缺失时生效；`integerTextOrUndefined` 只放行整数字面量
（`'1.0'` / `' 1'` / `'runtime-resource:x'` 回 `undefined`）、越界 `number` 抛 `/cast/`、
`'007'` 不归一（对照组是 `javaLongOrNullOf('007')` 为 `'7'`）。

## 扩展规则

- **新增函数必须同时加 tests**：没有用例的行为没有契约。
- **每条判据要有实测出处**：写清现象（`Boolean('0')` 为 `true`、19 位编号被舍成 `…592000`），
  不要写「按理说」。
- **不引入依赖**：本包的价值是「三边都能 import」，加 `lodash` 就等于放弃这个价值。
- **不再加第四种口径**：真要「trim 且键缺失」这种组合，先证明有真实消费方，并在文件头补上
  它是哪一种口径的变体；不要用一个布尔开关把三种口径合成一个函数。
- 新增导出要同步三处：本文件的 API 表、`README.md` 的 API 表、`aliases.mjs`（若新增子入口）。
