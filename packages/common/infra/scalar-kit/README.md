# @zjarlin/scalar-kit

与领域无关的标量归一转义：驱动交回的原始值（`unknown`）→ `string` / `number` / `boolean`，
含「键缺失写 `undefined`」与「写 `null`」两种口径、空串 trim、安全整数断言与带标签的必填断言。
纯函数、零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
维护与扩展规则见 [AGENTS.md](./AGENTS.md)。

## 为什么单独成包

`optionalText` / `intOf` / `boolOf` 这组函数在仓里有 **14 份**实现，名字相同、行为却分三种口径：

| 口径 | 行为 | 典型实现处 |
| --- | --- | --- |
| 「写 `null`」 | `null` / `undefined` → `null` | `entity-model` 的 `codec.ts`、`system-foundation/rows.ts`、`system-file/rows.ts` |
| 「键缺失」 | `null` / `undefined` → `undefined` | `system-api/legacy-rows.ts`、`scada-asset` 的 `optionalTextOf` |
| 「trim 后判空」 | 空串与纯空白也算「没给」 | `system-runtime-crud`、`system-user` 的 `trimmedOrNull` |

它们**逐字相同**却各带一份注释，带来三个具体问题：

- **静默漂移**：两份 `optionalText` 只改一处，另一处的行为就和它不一样了，而类型检查全绿。
- **口径靠猜**：读代码的人必须点进每个实现才知道「没值」是 `null` 还是缺键；
  宿主前端按 `??` 兜底的分支会因此静默走错。
- **测试落不下**：私有副本混在业务文件里，断言只能靠整条链路间接验证。

因此按仓库约定落成 `packages/common/<domain>-kit`：纯函数、零运行时依赖、自带 AGENTS / README / 测试。
三种口径**不能合并**成一个带开关的函数，所以本包给它们三个名字。

## 公共 API

| 子路径 | 导出 | 口径 | 说明 |
| --- | --- | --- | --- |
| `.`、`./shared` | `optionalText(value)` | 写 `null` | 缺失 → `null`，其余 `String(value)`；**保留空串** |
| `.`、`./shared` | `optionalTextOrUndefined(value)` | 键缺失 | 缺失 → `undefined` |
| `.`、`./shared` | `textOf(value)` | 非空列兜底 | 缺失 → `''` |
| `.`、`./shared` | `trimmedOrNull(value)` | trim 后判空 | 缺失/空串/纯空白 → `null`，其余 trim |
| `.`、`./shared` | `trimmedTextOrUndefined(value)` | trim 后判空 + 键缺失 | 同 `trimmedOrNull`，缺失表示成 `undefined` |
| `.`、`./shared` | `intOf(value)` | 宽容整数 | `toInt()`：`Math.trunc`，非有限值 → `null` |
| `.`、`./shared` | `intOrUndefined(value)` | 键缺失整数 | 缺失 → `undefined` |
| `.`、`./shared` | `longText(value)` | 十进制字符串 | `bigint` 列；`number` 越界**抛**（说明漏了 `cast(... as text)`） |
| `.`、`./shared` | `integerTextOrUndefined(value)` | 键缺失（加严） | 缺失或**非整数字面量** → `undefined`；整数值的 `number` 越界**抛**；只判形态不归一 |
| `.`、`./shared` | `boolOf(value)` | 布尔 | 认 `boolean` / `0`-`1` / `'t'` `'true'` `'1'`；缺失当 `false` |
| `.`、`./shared` | `boolOr(value, fallback)` | 布尔（领域兜底） | 缺失 → 调用方给的 `fallback` |
| `.`、`./shared` | `boolOrNull(value)` | 可缺失布尔 | 缺失 → `null`（NULL 与 false 能区分） |
| `.`、`./shared` | `nullableSafeInteger(value, label)` | 可空但精确 | 缺失 → `null`；有值但不精确 → 抛 `${label}非法` |
| `.`、`./shared` | `requiredInteger(value, label)` | 必填整数 | 缺失 → 抛 `${label}缺失` |
| `.`、`./shared` | `requiredText(value, label)` | 必填文本 | 缺失 → 抛；其余**不 trim**（口令里的空格是内容） |
| `.`、`./shared` | `safeIntegerOf(value)` | 精确整数 | 拒收小数与越界值 → `null` |

```ts
import {
  boolOf,
  intOf,
  longText,
  optionalText,
  optionalTextOrUndefined,
  trimmedOrNull,
} from '@zjarlin/scalar-kit/shared'

// 写侧：remark 是 string | null，「清空」与「从没值」筛选语义不同，保留空串。
const remark = optionalText(body.remark)

// 写侧：表单里删干净必须真的写回 NULL，不留空格串。
const displayName = trimmedOrNull(body.displayName)

// 读侧：编号走字符串（19 位雪花号经 Number() 会舍成同一个 double）。
const row = {
  id: longText(raw.id),
  ...(optionalTextOrUndefined(raw.name) === undefined ? {} : { name: optionalTextOrUndefined(raw.name) }),
  sort: intOf(raw.sort),
  enabled: boolOf(raw.enabled), // 0 / 1 / 't' / 'true' / '1' 都认
}
```

## 三个「不要」（都是实测）

1. **`boolean` 不要用 `Boolean(value)`。** sql.js 交回 `0` / `1` 的**数字**，`Boolean(0)` 是 `false`
   但 `Boolean('0')` 是 `true`；历史夹具里还有 `'t'` / `'f'`。`boolOf` 认这三种形状。
2. **`number` 不要用 `Number(value)` 直接收。** 19 位雪花号经 `Number()` 会舍成同一个 double
   （`2123782952679591936` → `2123782952679592000`）。编号必须走 `longText`（字符串），
   只有真的是整数列的地方才用 `intOf`。
3. **`string` 不要用模板串。** `String(undefined)` 是 `'undefined'`，那串会原样进库。

## 现状（2026-11 收口后）

已在 10 个包落地：`system-api`、`system-auth`、`system-foundation`、`system-user`、`system-message`、
`system-logger`、`system-runtime-crud`、`system-sms`、`biz/scada/scada-asset`，以及 `entity-model`
（`codec.ts` 保留同名薄导出）。`system-auth` 的 `optionalInteger` 与 `system-user` 的
`nullableBoolean` 是**有意保留的本地包装**，理由见 [AGENTS.md](./AGENTS.md) 的「真实消费入口」。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 驱动交回的 `string` / `number` / `boolean` 归一 | 本包 | 三个「没值」口径各有名字 |
| `timestamp` / `date` / `time` 的方言归一 | `@zjarlin/date-kit` | 有占位日期与本地墙钟语义 |
| JSON 文本解析、`$` 指令键剥离 | `@zjarlin/json-kit` | 严格/宽松两套语义自成一包 |
| 编号「必须 `cast(... as text)`」的 SQL 纪律 | `entity-model` 的 `column.ts` | 本包只承接投影之后的值 |
| 字段必填的业务报错文案 | 调用点（控制器 / 资源定义） | 属于领域语义 |

## 验证

```bash
cd studio/packages/common/infra/scalar-kit && bun run test        # node --test 'tests/**/*.test.mjs'
cd studio/packages/common/infra/scalar-kit && bun run typecheck   # tsc --noEmit -p tsconfig.json
cd studio && bun run test:scalar-kit
```

用例 16 条：三种口径与两个组合口径逐条钉住（保留空串 / 不产出 `null` / 兜底 `''` / 纯空白清成 `NULL`）、
`intOf` 的 `toInt()` 截断、`longText` 对越界数字抛 `/cast/`、`boolOf('0')` 与 `Boolean('0')` 的对照、
`boolOrNull` 区分 NULL 与 false、三个带标签断言的文案、`safeIntegerOf` 拒收小数与越界值。

本包当前还没有仓内 import 点（`git grep '@zjarlin/scalar-kit'` 除本包与登记面外无命中），
别名与宿主依赖已就位，迁移按包逐个进行。
