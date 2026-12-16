# json-kit Agent 使用指南

`@zjarlin/json-kit` 是 studio 的**JSON 能力底座**：严格解析 JSON 文本、判断是不是 JSON 对象、
递归剥掉前端注入的 `$` 指令键。它是纯函数集合，不是 Cordis 服务，没有生命周期。

## 职责边界

- **只有 `shared/` 半边**：零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
  没有 `backend/`、没有 `frontend/`、没有 `pages.ts`。
- **只做与领域无关的 JSON 能力**：解析、判形、剥指令键、整数字面量原文保真。
- **不做资源定义校验**：`objectOf(value, label)`、`optionalText`、`booleanValue` 这类
  「某字段必须是对象 / 必须是非空字符串」的规则属于调用方的领域语义，留在调用方，
  不要搬进来把本包变成垃圾桶。
- **不映射业务错误**：`parseJsonText` 只抛普通 `Error`（保留 `cause`），
  要不要把它翻成 `platformError('validation', …)` 由调用方决定。本包不依赖 `@zjarlin/platform-http` / `platform-http-contract`。
- **不提供宽松解析**：解析失败原样返回入参的宽松语义在 `@zjarlin/ui-kit` 的 `jsonParse`（前端表单配置用）。
  两套语义同时存在是刻意的，不要合并成一个带开关的函数。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./shared`，都指向 `shared/index.ts`。
- 运行期依赖：**无**。`@types/bun` 与 `typescript` 只在 `devDependencies`，供 182 的自证使用。
- 仓库内消费一律写包名：`import { parseJsonText } from '@zjarlin/json-kit/shared'`，
  不要写跨包深层相对路径，也不要在功能文件里再抄一份 `parseJson`。

## 最小使用

```ts
import { isJsonObject, parseJsonText, stripJsonDirectives } from '@zjarlin/json-kit/shared'

// 严格解析：登记损坏要能被上层判出来，不要静默兜底成原串。
const definition = parseJsonText(row.definition)
if (!isJsonObject(definition)) {
  throw new Error('资源定义必须是对象')
}

// 写库前剥掉表格组件注入的渲染态键（$index / $cellEdit / $id），数组与嵌套对象一起剥。
const stored = JSON.stringify(stripJsonDirectives(input))
```

## 整数字面量原文保真（旁表）

JSON 里超过 `Number.MAX_SAFE_INTEGER` 的整数 token（典型是 19 位业务主键）经 `JSON.parse`
会变成附近另一个 `number`。本包用**旁表**保留原文，解析结果与朴素 `JSON.parse` **同形**：

```ts
import {
  copyIntegerText,
  exactIntegerTextAt,
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers,
} from '@zjarlin/json-kit/shared'

const body = parseJsonPreservingIntegers(`{"id":2080523674778288136}`) as Record<string, unknown>
exactIntegerTextAt(body, 'id') // '2080523674778288136'
stringifyJsonPreservingIntegers(body) // '{"id":2080523674778288136}'
```

- 原文记在 `WeakMap<父容器, Map<槽位, 原文>>` 里，只能通过「父容器 + 槽位」取，
  **没有按裸值反查的入口**：跨请求污染与同树歧义都会造成数据损坏。
- `parseJsonWithNumberSources()` 一次解析同时交回全部数字 token 的原文索引，供需要区分
  `1` 与 `1.0` 字面量的调用方使用；两份索引必须来自同一次解析，不能各自 `JSON.parse`。
- **投影/复制对象树会换掉父容器**：从解析树挑字段拼新对象时，逐字段调用
  `copyIntegerText(source, target, slot)`，否则 19 位整数会静默退回舍入值。
- 落库不要直接 `JSON.stringify()` 一棵旁表树：走 `stringifyJsonPreservingIntegers()`，
  它用 `JSON.rawJSON` 把原文写回数字字面量。运行期没有 `JSON.rawJSON` 时回退为朴素序列化。
- 门的开关：`integerTextFidelityAvailable()` / `jsonSourceFidelityAvailable()` 只在测试与
  能力探测里用，业务代码不要靠它们分支。
- **标量跨链路用标记，不走旁表**：`parseJsonPreservingUnsafeIntegers()` 只把无法安全往返
  `number` 的整数 token 换成 `JSON.rawJSON`，`rawJsonNumber()` 供请求阈值等额外入口生成同类
  标记，`jsonTokenText()` 取回原文。MQTT 点位值要经过工程换算与 `JSON.stringify()` 落库，
  父容器会被替换，旁表无法安全跟随；协议读数因此使用标记。浮点与安全整数保持普通 `number`。

HTTP 请求体层（`@zjarlin/platform-wire/backend`）继续从本包导入并转发同名导出；真正的实现只在本包。
（2026-12-07 拆包后 `platform-http/shared` 只剩一个转发壳：身份与错误语义在 `platform-http-contract`，编解码在 `platform-wire`。）

## 生命周期与错误

- 无状态、无生命周期、无连接、无缓存：任何时刻都可以在任意边调用。
- `parseJsonText` 失败抛 `Error('JSON 数据格式非法', { cause: SyntaxError })`。
  上游需要区分「资源登记损坏」与「客户端参数非法」时，按调用点各自处理：
  批量列出资源可以 `catch` 后跳过该条，客户端查询参数非法则翻成 `400`。
- `stripJsonDirectives` 永远返回新值，**不修改入参**；原始值与数组元素原样返回。

## 验证

本地可做编辑、静态核对与 `node --test` 纯函数用例；本包测试要跑 `bun`，本地没有 `bun`（`bun: command not found`），这部分在容器或 182 执行。

```bash
# 182 容器内
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/infra/json-kit && bun install"
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/infra/json-kit && bun test tests"
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/infra/json-kit && bun x tsc --noEmit -p tsconfig.json"
```

宿主消费方的回归一并跑（它们调用了本包）：

```bash
docker exec ts-bun-dev sh -c "cd /w/backend-ts && bun install && bun run typecheck && bun test tests"
docker exec ts-bun-dev sh -c "cd /w/studio/packages/system/system-runtime-crud && bun test tests"
```

## 不能做的事

- 不要把资源定义校验、字段类型判断、业务必填规则搬进来：本包不认识表、租户、权限。
- 不要在这棵树被复制之后指望旁表还跟着走：旁表按父容器身份索引，深拷贝、展开、
  结构化克隆都会让原文消失。要么按槽位 `copyIntegerText()`，要么保留原容器。
- 不要 import `@zjarlin/platform-http` / `@zjarlin/tgm-ext` / `elysia` / `vue`：
  本包是零依赖的纯函数层，加依赖就失去「三边都能用」的唯一价值。
- 不要为了「统一入口」再加一层 1:1 转发包装：`parseJsonText` 本身已经是语义 API。
- 不要在功能文件里保留第二份 `parseJson` / `cleanJson` / `isObject`：
  副本会静默漂移，且让真实依赖关系看不出来。
