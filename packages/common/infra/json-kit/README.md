# @zjarlin/json-kit

与领域无关的 JSON 能力：严格解析 JSON 文本、判断是不是 JSON 对象、递归剥掉前端注入的 `$` 指令键。
纯函数、零运行时依赖，Node / Bun / 浏览器三边都能直接 import。
维护与扩展规则见 [AGENTS.md](AGENTS.md)。

## 为什么单独成包

这些函数原先以私有函数的形式散落在功能文件里（典型是运行时 CRUD 的 `database-runtime.ts`），
同一份实现还有第二份副本。工具函数堆在功能文件里会带来三个具体问题：

- **静默漂移**：两份 `parseJson` 只改一处，另一处的错误文案与行为就和它不一样了。
- **依赖关系不可见**：看 import 头以为这个文件只依赖数据库与 HTTP，实际还自带一套 JSON 语义。
- **测试落不下**：私有函数没法单独覆盖，只能靠整条 CRUD 链路间接验证。

因此通用能力一律收进 `packages/common/<domain>-kit`，功能文件只保留编排。

## 公共 API

| 子路径 | 导出 | 说明 |
| --- | --- | --- |
| `.`、`./shared` | `isJsonObject(value)` | 是否为普通键值对象；排除 `null`、数组与原始值 |
| `.`、`./shared` | `parseJsonText(text)` | 严格解析；格式非法抛 `Error('JSON 数据格式非法', { cause })` |
| `.`、`./shared` | `stripJsonDirectives(value)` | 递归剥离以 `$` 开头的键，返回新值，不修改入参 |
| `.`、`./shared` | `rawJsonNumber(text)` | 把合法 JSON 数字原文包成 `JSON.rawJSON` 标记；运行期不支持时返回 `null` |
| `.`、`./shared` | `parseJsonPreservingUnsafeIntegers(text)` | 解析 JSON，只把无法安全往返 `number` 的整数 token 换成保真标记 |
| `.`、`./shared` | `jsonTokenText(value)` | 从真实保真标记取回数字原文 |

```ts
import { isJsonObject, parseJsonText, stripJsonDirectives } from '@zjarlin/json-kit/shared'

const definition = parseJsonText(row.definition)
if (!isJsonObject(definition)) {
  throw new Error('资源定义必须是对象')
}
const stored = JSON.stringify(stripJsonDirectives(input))
```

## 整数标量与旁表的分工

资源对象需要保持原来的 JSON 对象形状时走旁表，用父容器和槽位读取整数原文。协议读数只取一个标量、后续还要做工程换算和写库时，则用保真标记让原文跟着值移动：

```ts
import {
  jsonTokenText,
  parseJsonPreservingUnsafeIntegers,
  rawJsonNumber,
} from '@zjarlin/json-kit/shared'

const value = parseJsonPreservingUnsafeIntegers('9007199254740993')
jsonTokenText(value) // '9007199254740993'
JSON.stringify({ value }) // '{"value":9007199254740993}'

const threshold = rawJsonNumber('9007199254740993')
```

`parseJsonPreservingUnsafeIntegers` 只处理无法安全往返的整数 token。安全整数与 `20.0` 等浮点写法保持普通 `number`，避免把合法数值误判成非数值。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 存储侧登记/字段值的严格解析 | `parseJsonText`（本包） | 损坏必须能被上层判出来，静默兜底会把坏登记当合法资源 |
| 前端表单配置的宽松解析 | `@zjarlin/ui-kit` 的 `jsonParse` | 配置缺省不该让页面抛错，历史行为就是回退原串 |
| 后端判断「能不能按对象读键」 | `isJsonObject`（本包） | 零依赖，`shared/` 可被任意边复用 |
| 前端通用类型判断 | `@zjarlin/ui-kit` 的 `is` / `isObject` | 那是前端工具集（含 `isString` / `isDate` 等一整套），不要反过来搬进后端包 |

`$` 前缀键由表格组件注入（`$index`、`$cellEdit`、`$id`），是渲染态而非业务字段；
前端 `runtime-crud` 也有一份 `cleanRow`（`frontend/controller.mjs`），它额外拦 `__proto__` 等原型污染键，
是浏览器边界上的独立防线，两者职责不同，不要合并。

## 验证

本地可做编辑、静态核对与 `node --test` 纯函数用例；本包测试要跑 `bun`，本地没有 `bun`（`bun: command not found`），这部分在容器或 182 执行：

```bash
cd studio/packages/common/infra/json-kit && bun install
cd studio/packages/common/infra/json-kit && bun test tests
cd studio/packages/common/infra/json-kit && bun x tsc --noEmit -p tsconfig.json
```

调用了本包的宿主与功能包必须一起回归：

```bash
cd backend-ts && bun install && bun run typecheck && bun test tests
cd studio/packages/system/system-runtime-crud && bun test tests
```
