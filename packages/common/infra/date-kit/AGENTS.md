# date-kit Agent 使用指南

`@zjarlin/date-kit` 是 studio 的**时间能力底座**：本地墙钟 `yyyy-MM-dd HH:mm:ss` 的格式化与归一、
`date` 列 `yyyy-MM-dd` 的归一、`time` 列 `HH:mm:ss` 的归一、墙钟 ↔ epoch 毫秒换算、秒/分钟加减与比较。
它是纯函数集合，不是 Cordis 服务，没有生命周期，也没有任何 I/O。

## 职责边界

- **只有 `shared/` 半边**：零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
  没有 `backend/`、没有 `frontend/`、没有 `pages.ts`、没有 Vue 组件。
- **只做五件机械操作**：格式化、归一、换算、加减、比较。不判断「超过 60 秒」「今天第几条」，
  那是调用方的业务判据。
- **不认时区配置**：本仓时间列的语义就是「服务器本地墙钟」，没有 `tz` 参数，也没有
  `YYYY-MM-DDTHH:mm:ssZ` 这种带偏移的形态。真要 UTC，`Date.toISOString()` 已经给了，不走本包。
- **不认租户、表、字段类型**：函数只看值（`Date` / 文本 / 数字），不知道这列属于哪张表、
  哪个租户、是不是 `create_time`。
- **不做前端显示格式化**：「几天前」「今天 14:30」这类人话在
  `@zjarlin/ui-foundation` 的 `time/format-time.ts`（认 `dayjs`、认 `el-date-picker` 的快捷项）。
  本包产出的是**落库字面量**，两者口径不同、不能合并。

## 三条硬语义（实测，不是风格）

1. **本地墙钟，不是 UTC。** `toISOString()` 在东八区整体偏 8 小时。两种方言的时间列都是无时区的
   （PostgreSQL `timestamp without time zone`、sql.js `TEXT`），写 UTC 会让「今天建的租户」显示成昨天。
2. **不传 `Date` 对象给写侧。** `pg` 把 `Date` 按本地时区解释后序列化，列再按本地时区解析 ——
   一次穿越两种解释，夏令时地区会漂一小时。文本是两种方言上唯一稳定的形态。
3. **截到秒。** Kotlin 写库是 `LocalDateTime.now()`（带微秒），但平台 Jackson 格式化器不带小数，
   响应里永远只有秒；读侧也只保留秒。微秒被**忽略**（不是四舍五入），因此「60 秒间隔」这类判据
   只会更宽松最多 1 秒。

## 为什么三种列形状不合并成一个归一函数

`timestamp` / `date` / `time` 在 `pg` 上都可能变成 `Date`，但**占位日期不同**：

| pg 类型 | `pg` 给出的值 | 取什么 |
| --- | --- | --- |
| `timestamp` | 本地时区的 `Date` | 年月日时分秒 |
| `date` | 本地 `00:00:00` 的 `Date` | 只取年月日 |
| `time` | **`1970-01-01`** 那天加时分秒的 `Date` | 只取时分秒 |

用一个「万能归一」加开关，等于把「取错哪一段」变成运行期才知道的事 —— 菜单的 `createTime`
曾因手写 UTC getter 整体偏 8 小时、`time` 列取年日会显示「1970 年」。三个函数各自只回答一件事，
调用点按列类型挑一个，读代码的人不必反查占位日期。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./shared`，都指向 `shared/index.ts`。
- 运行期依赖：**无**。`typescript` 只在 `devDependencies`，供 `bun run typecheck` 使用。
- 仓库内消费一律写包名：`import { nowText } from '@zjarlin/date-kit/shared'`。
  不要写跨包深层相对路径，也不要在功能文件里再抄一份 `nowText` / `currentTimestamp`。
- 别名已登记在两处，新增入口要同步：`studio/scripts/feature-package-check/aliases.mjs`
  与宿主 `ui/vite.config.ts` 的 `resolve.alias`。

## 公共 API

| 导出 | 说明 |
| --- | --- |
| `dateTimeTextOfDate(value)` | `Date` → 本地墙钟 `yyyy-MM-dd HH:mm:ss`；无效 `Date` 回 `null` |
| `nowText()` | 现在的本地墙钟 `yyyy-MM-dd HH:mm:ss`（写 `create_time` / `update_time` 用它） |
| `textOfEpochMillis(epochMillis)` | epoch 毫秒 → 本地墙钟；无效毫秒（`NaN` / 越界）回 `''` |
| `epochMillisOf(text)` | 本地墙钟 → **本地时区** epoch 毫秒；认不出来回 `NaN`；秒以下小数忽略 |
| `plusSeconds(text, seconds)` | 墙钟 + 秒（跨分、跨时、跨日由 `Date` 进位） |
| `plusMinutes(text, minutes)` | 墙钟 + 分钟 |
| `isBefore(a, b)` | `a` 早于 `b`（Kotlin `LocalDateTime.isBefore`） |
| `isAfter(a, b)` | `a` 晚于 `b`（Kotlin `LocalDateTime.isAfter`） |
| `calendarDateOf(text)` | 墙钟 → 日历日 `yyyy-MM-dd`（只 slice 前 10 位，判「同一天」用） |
| `dateTimeText(value)` | 读侧归一：`unknown` → 墙钟文本；`Date` 走本地 getter、文本截到秒、`null` 回 `null`、形状不认识**原样返回** |
| `dateText(value)` | 读侧归一：`unknown` → `yyyy-MM-dd`（`date` 列）；同样不静默抹值 |
| `timeText(value)` | 读侧归一：`unknown` → `HH:mm:ss`（`time` 列）；`Date` 只取时分秒 |

三条读侧归一共同的取舍：**形状不认识时原样返回 `String(value)`，不回 `null`**。
静默抹成 `null` 会把「库里有值但格式奇怪」变成「这一列为空」，那种丢失在生产里查不出来。
要不要把它变成 400 由调用点决定 —— 那属于业务判据，由调用点（或 `entity-model` 侧）自己套
一层薄包装承担；本包不提供，因为它不认识 HTTP 与错误码。

`calendarDateOf` **不叫** `localDateOf`：`system-api` 的 `legacy-conditions.ts` 已有同名函数，
语义是「把请求参数强制成 Kotlin `LocalDate`」（认数组、认 ISO、认空串，还能报 400）。
两个同名不同义的东西放在一个仓里，读代码的人一定会错认。

## 最小使用

```ts
import {
  dateText,
  dateTimeText,
  nowText,
  plusMinutes,
  isBefore,
} from '@zjarlin/date-kit/shared'

// 写侧：两条时间列用同一个来源，写进去与读回来逐字相同。不要用 SQL 的 CURRENT_TIMESTAMP
// —— 两种方言都支持它，但 pg 读回的是带时区的 Date。
const at = nowText()

// 读侧：一行行归一到协议形状（raw + CAST 投影之后的最后一段）。
const row = {
  createTime: dateTimeText(raw.create_time),
  entryDate: dateText(raw.entry_date),
}

// 判据：过期时间是否已经过去（墙钟文本直接比，不用转 Date）。
const expired = isBefore(expiresAt, nowText())

// 会话续期：墙钟进、墙钟出。
const next = plusMinutes(nowText(), 30)
```

## 生命周期与错误

- 无状态、无生命周期、无连接、无缓存：任何时刻都可以在任意边调用。
- **不抛业务异常**：无效 `Date` 与缺失值回 `null`，不可解析的文本回 `NaN` —— 读侧一条坏行
  不该让整个列表 500。
- 全部函数**不修改入参**（入参都是原始值或 `Date`，本来也没有可变状态）。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 落库字面量、协议里的墙钟文本、读侧方言归一 | 本包 | 与 JVM `LocalDateTime` 逐字对齐 |
| 前端显示、相对时间、日期选择器快捷项 | `@zjarlin/ui-foundation` 的 `time/format-time.ts` | 认 `dayjs`、认人话，产出的是给人看的字符串 |
| 「必填时间读到就 400」的断言 | 调用点自己的一层薄包装 | 业务判据 + 错误码，本包不认识 HTTP |
| JSON 解析与 `$` 指令键剥离 | `@zjarlin/json-kit` | 同族 `<domain>-kit`，不要互相搬函数 |
| 驱动交回的标量（`optionalText` / `intOf` / `boolOf`） | `@zjarlin/scalar-kit` | 非时间列；三个「没值」口径各有名字 |

## 验证

```bash
cd studio/packages/common/infra/date-kit && bun run test        # node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/date-kit && bun run typecheck   # tsc --noEmit -p tsconfig.json

# 或在 studio 根统一跑
cd studio && bun run test:date-kit
```

当前 13 条用例，覆盖：`nowText` 的定宽 19 位与「无毫秒、无 `T`」、本地 getter 与东八区不偏、
无效 `Date` 回 `null`、`dateTimeText` 的 TEXT/`Date`/`null`/畸形串四个分支、`dateText` 的
「不退一天」、`epochMillisOf` 的往返与 `NaN`、`plusSeconds` / `plusMinutes` 跨分跨时跨日、
`isBefore` / `isAfter` 的等值边界、`calendarDateOf` 判同一天、`timeText` 的 1970 占位日期。
改公共 API 时同步跑消费方类型检查：`system-api` / `system-auth` / `system-foundation` / `system-post` /
`system-runtime-crud` / `system-sms` / `system-tenant` / `system-user` / `system-file` 共 9 个 `system` 包，加上
`common/infra-backend/entity-model`（`dateTimeText` / `dateText` 的同名薄导出）直接依赖本包。

## 扩展规则

- **新增函数必须同时加 tests**：没有用例的行为没有契约，下一个人只能靠猜。
- **每条判据要有实测出处**：写清「哪次运行、哪个端点、什么现象」，不要写「按理说」。
  密度优先：三条硬语义就是这么来的。
- **不引入依赖**：本包的价值是「三边都能 import」，加 `dayjs` / `luxon` 就等于放弃这个价值
  （显示侧的 `dayjs` 在 `ui-foundation`，那是另一件事）。
- **不再加时区参数**：出现 `tz` 形参就意味着有第二套协议；那应该是一个新包，不是本包的一个开关。
- 新增导出要同步三处：本文件的 API 表、`README.md` 的 API 表、`aliases.mjs`（若新增子入口）。
