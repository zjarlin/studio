# @zjarlin/date-kit

与领域无关的时间能力：本地墙钟 `yyyy-MM-dd HH:mm:ss` 的格式化与归一、`date` 列 `yyyy-MM-dd`、
`time` 列 `HH:mm:ss`、墙钟 ↔ epoch 毫秒换算、秒/分钟加减与比较。纯函数、零运行时依赖，
Node / Bun / 浏览器三边都能直接 import。维护与扩展规则见 [AGENTS.md](./AGENTS.md)。

## 为什么单独成包

「本地墙钟 `yyyy-MM-dd HH:mm:ss`」在仓里有 **14 份**手写副本（本包 `shared/index.ts` 文件头记的口径：
`nowText` / `currentTimestamp` 两个名字 + `system-sms` 一整套 `timestampOf` / `plusSeconds` /
`plusMinutes` / `isBefore`），另有 **4 份**「`unknown` → 时刻文本」的归一（`dateTimeText`，
返回值 `null` / `undefined` / 不写三个口径各不相同）。它们**逐字相同**却各带一份注释，带来三个具体问题：

- **改一处就漂一半**：格式一改，一半的表写入另一种形状，症状是「某些列表的最近更新时间错 8 小时」，
  不是编译错。
- **方言差异靠记忆**：`timestamp` / `date` / `time` 在 `pg` 上都可能变成 `Date`，占位日期各不相同。
  `system-user` 的 `menu-read.ts` 曾是 `getUTCFullYear()` / `getUTCHours()` 的私有实现 ——
  `pg` 把 `timestamp without time zone` 按**本地**时区解析成 `Date`，再用 UTC getter 取回来，
  整体偏了一个时区偏移量（东八区偏 8 小时），于是 `createTime` / `updateTime` 与同一端点的
  其它时间列互相矛盾。这是真实缺陷，不是风格问题。
- **测试落不下**：私有副本混在业务文件里，断言只能靠页面手测。

因此按仓库约定落成 `packages/common/<domain>-kit`：纯函数、零运行时依赖、自带 AGENTS / README / 测试。

## 三条硬语义

1. **本地墙钟，不是 UTC。** `toISOString()` 在东八区整体偏 8 小时；两种方言的时间列都是无时区的
   （PostgreSQL `timestamp without time zone`、sql.js `TEXT`），写 UTC 会让「今天建的租户」显示成昨天。
2. **不传 `Date` 对象给写侧。** `pg` 把 `Date` 按本地时区解释后序列化，列再按本地时区解析 ——
   一次穿越两种解释，夏令时地区会漂一小时。文本是两种方言上唯一稳定的形态。
3. **截到秒。** Kotlin 写库是 `LocalDateTime.now()`（带微秒），平台 Jackson 格式化器不带小数，
   响应里永远只有秒；读侧也只保留秒。秒以下小数被**忽略**而不是四舍五入，「60 秒间隔」这类判据
   只会更宽松最多 1 秒。

## 公共 API

| 子路径 | 导出 | 说明 |
| --- | --- | --- |
| `.`、`./shared` | `dateTimeTextOfDate(value: Date)` | `Date` → 本地墙钟 `yyyy-MM-dd HH:mm:ss`；无效 `Date` 回 `null` |
| `.`、`./shared` | `nowText()` | 现在的本地墙钟；写 `create_time` / `update_time` 用它 |
| `.`、`./shared` | `textOfEpochMillis(epochMillis: number)` | epoch 毫秒 → 本地墙钟 |
| `.`、`./shared` | `epochMillisOf(text: string)` | 本地墙钟 → **本地时区** epoch 毫秒；认不出来回 `NaN` |
| `.`、`./shared` | `plusSeconds(text, seconds)` | 墙钟 + 秒 |
| `.`、`./shared` | `plusMinutes(text, minutes)` | 墙钟 + 分钟 |
| `.`、`./shared` | `isBefore(a, b)` | `a` 早于 `b`（Kotlin `LocalDateTime.isBefore`） |
| `.`、`./shared` | `isAfter(a, b)` | `a` 晚于 `b`（Kotlin `LocalDateTime.isAfter`） |
| `.`、`./shared` | `calendarDateOf(text)` | 墙钟 → 日历日 `yyyy-MM-dd`（判「同一天」用 `===`） |
| `.`、`./shared` | `dateTimeText(value: unknown)` | 读侧归一 → `yyyy-MM-dd HH:mm:ss` |
| `.`、`./shared` | `dateText(value: unknown)` | 读侧归一 → `yyyy-MM-dd`（`date` 列） |
| `.`、`./shared` | `timeText(value: unknown)` | 读侧归一 → `HH:mm:ss`（`time` 列） |

```ts
import { dateText, dateTimeText, isBefore, nowText, plusMinutes } from '@zjarlin/date-kit/shared'

// 写侧：同一来源生成两条时间列，写进去与读回来逐字相同。
// 不要用 SQL 的 CURRENT_TIMESTAMP —— pg 读回的是带时区的 Date。
const at = nowText()

// 读侧：raw + CAST 投影之后，把方言形状归一到协议文本。
const row = { createTime: dateTimeText(raw.create_time), entryDate: dateText(raw.entry_date) }

// 判据与续期：墙钟文本直接比、直接加，不用转 Date。
const expired = isBefore(expiresAt, nowText())
const renewed = plusMinutes(nowText(), 30)
```

三种读侧归一共同的取舍：**形状不认识时原样返回 `String(value)`，不回 `null`**。
静默抹成 `null` 会把「库里有值但格式奇怪」变成「这一列为空」，那种丢失在生产里查不出来。

## 为什么三种列形状不合并

`timestamp` / `date` / `time` 在 `pg` 上都可能变成 `Date`，但占位日期不同：

| pg 类型 | `pg` 给出的值 | 本包的函数取什么 |
| --- | --- | --- |
| `timestamp` | 本地时区的 `Date` | `dateTimeText` 取年月日时分秒 |
| `date` | 本地 `00:00:00` 的 `Date` | `dateText` 只取年月日 |
| `time` | **`1970-01-01`** 那天加时分秒 | `timeText` 只取时分秒 |

用一个带开关的「万能归一」，会把「取错哪一段」推迟到运行期才知道：`time` 列取年日会显示
「1970 年」，`date` 列用 `toISOString().slice(0, 10)` 在东八区会退一天
（`2026-01-02 00:00 +08:00` = `2026-01-01T16:00Z`）。三个函数各自只回答一件事。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 落库字面量、协议墙钟文本、读侧方言归一 | 本包 | 与 JVM `LocalDateTime` 逐字对齐 |
| 前端显示、相对时间、日期选择器快捷项 | `@zjarlin/ui-foundation` 的 `time/format-time.ts` | 认 `dayjs`、认人话；本包产出的是给库看的 |
| 「必填时间读到就 400」的断言 | 调用点自己的一层薄包装 | 业务判据 + 错误码，本包不认识 HTTP |
| 非时间列标量（`optionalText` / `intOf` / `boolOf`） | `@zjarlin/scalar-kit` | 三个「没值」口径各有名字 |
| JSON 解析与 `$` 指令键剥离 | `@zjarlin/json-kit` | 同族 `<domain>-kit`，不互相搬函数 |

## 验证

```bash
cd studio/packages/common/infra/date-kit && bun run test        # node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/date-kit && bun run typecheck   # tsc --noEmit -p tsconfig.json
cd studio && bun run test:date-kit
```

用例 13 条：`nowText` 定宽 19 位且无毫秒/无 `T`、本地 getter 与东八区不偏、无效 `Date` 回 `null`、
`dateTimeText` 的 TEXT / `Date` / `null` / 畸形串四个分支、`dateText` 不退一天、`epochMillisOf` 往返与 `NaN`、
`plusSeconds` / `plusMinutes` 跨分跨时跨日、`isBefore` / `isAfter` 等值边界、`calendarDateOf` 判同一天、
`timeText` 的 1970 占位日期。

消费方一并回归：`system-api` / `system-auth` / `system-foundation` / `system-post` /
`system-runtime-crud` / `system-sms` / `system-tenant` / `system-user` / `system-file` 九个 `system` 包，
加上 `common/infra-backend/entity-model`（`dateTimeText` / `dateText` 的同名薄导出）。
