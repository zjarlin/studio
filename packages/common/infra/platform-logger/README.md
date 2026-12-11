# @zjarlin/platform-logger

前后端**共用一份日志抽象**：契约、判档、字段归一、级别分派全在 `shared/`，
两侧只实现「落到哪儿」。

| 半边 | 入口 | 落点（sink） | 谁用 |
| --- | --- | --- | --- |
| `shared/` | `@zjarlin/platform-logger/shared` | 无（契约 + `createLogger`） | 任意一侧都可 import |
| `backend/` | `@zjarlin/platform-logger/backend` | `process.stdout` / `process.stderr`，补 `at`、一行一条 JSON | `backend-ts` 与独立 worker 进程 |
| `frontend/` | `@zjarlin/platform-logger/console` | `console.debug/info/warn/error`，加前缀 | 宿主 `ui/` 与页面包 |

「统一抽象」是结构事实而不是约定：`shared/core.ts` 的 `createLogger(level, sink)` 是
**唯一**做判档、`normalizeLogFields` 与四档分派的地方；`backend/stdout.ts` 与
`frontend/console.ts` 各自只提供一个 `(level, message, fields) => void` 的 sink。
两个落点入口都 `export * from "../shared"`，所以调用点只 import 一个子路径就能同时拿到
`Logger` / `LogLevel` / `logError` 与工厂函数。

## 为什么单独成包

同一个仓库里有五套「日志形状」并存过：

| 形状 | 位置 | 问题 |
| --- | --- | --- |
| `RuntimeLogger` | 宿主 `app/host/logger.ts`（现由 `@zjarlin/config-center/backend/logger` 装配） | 前端不可达：实现里直接 `process.stdout.write` |
| `Pick<Console, 'info' \| 'warn' \| 'error'>` | `iot-device/shared/worker-options.ts` | 与上面结构兼容，但没人说得出「兼容」是不是巧合 |
| `PlcLogger` | `plc4x-ts/backend/log.ts` | `(level, message, detail)` 三参形态；领域端口，且**不依赖本包**（通用协议库不带平台日志依赖） |
| `RuleEventRuntimeLogger` | `iot-alert`（原 `iot-rule`，2026-12 并入） | 只有 `warn`，是**收窄端口**而不是另一套实现 |
| 裸 `console.*` | 前端 80 处 | 没有档位、没有字段、`console.log` 残留 24 处 |

收口进度（可执行、不是清单）：前端已改走的调用点是**宿主壳**（`ui/src/host/routing/index.ts`）、
**请求层**（`http/frontend/axios-client/service.ts`）、**导航装配**（`ui-kit` 的
`useMenuNavigation.ts`）、**账号与登录**（`account.ts` / `LoginForm.vue` /
`MobileLoginForm.vue`）、**配置中心**（`config-center/frontend/application.ts`）与
**插件市场**（`plugin-market/frontend/index.ts`）。后端侧 `backend-ts/src` 已不再手抄
`errorName` / `errorStack`：启动失败（`startup/application.ts`）与退出失败
（`app/host/plugins.ts`）都走 `logError`，四件套只有一份实现。剩下的是大屏/编辑器里的
`console.log('progress', …)` 一类**调试残留**（本该直接删）与 Node 侧探针脚本，
它们不是「第二套日志契约」。

`platform-http` 的访问日志仍自己拼 `errorName` / `errorMessage`：它要先按 HTTP 边界
决定哪些字段能出（脱敏、路由分类、`durationMs`），再交给 sink —— 那边的字段表是
**协议**，不是「错误四件套」的副本，保持现状。

前三套的差异不带来任何能力，只让「一条日志长什么样」有三个答案。这个包把**契约**
（档位、字段、保留字、序列化）收敛成一份，两个落点各自实现；`PlcLogger` 与
`RuleEventRuntimeLogger` 是**领域端口**（一个要传结构化地址、一个只关心告警面），
保留原样。`RuleEventRuntimeLogger` 可以从这里取 `LogLevel` / `LogFields` 类型；
`PlcLogger` **不取** —— `plc4x-ts` 是通用协议库，不依赖任何日志库（含本包），
档位与字段类型由它自己声明，宿主把 `plc.onLog` 适配成平台 logger 即可。

## 不做什么

- **不做脱敏**。脱敏是 HTTP 边界的知识（哪些请求头、哪个请求体的哪个键），住在
  `@zjarlin/platform-http/backend` 的 `log-redaction.ts`。日志出口既不知道也不该知道
  「password 要打星号」。
- **不做采集 / 上报**。这里只写本地落点。要接 Sentry / OTLP 时，把 `Logger` 实现换成
  多路写入即可，契约不用改。
- **不提供全局单例**。`createStdoutLogger()` / `createConsoleLogger()` 都是普通工厂：
  宿主自己决定档位、前缀与写入点，功能包只接收 `Logger` 接口。
- **不在 `shared/` 里做环境判断**。`shared/` 不允许出现 `process` / `console` /
  `window`；一旦按 `typeof process` 分支，浏览器与 Bun 的差异就藏进运行期，
  构建产物里既看不出来也测不到。前端误 import `backend/` 会直接 `ReferenceError`
  （宿主 `vite.config.ts` 只把 `process.env` define 成 `{}`，不注入 `process`）。

## 公共 API

### 契约（`shared`）

```ts
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type LogFields = Readonly<Record<string, unknown>>

export interface Logger {
  debug(message: string, fields?: LogFields): void
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
}

/** 落点：已判档、字段已归一的一条日志。 */
export type LogSink = (level: LogLevel, message: string, fields: LogFields) => void

export const DEFAULT_LOG_LEVEL: LogLevel
/** 唯一的实现：判档 + 归一 + 分派。两个落点都只实现 `LogSink`。 */
export function createLogger(level: LogLevel, sink: LogSink): Logger

export const LOG_LEVEL_VALUE: Readonly<Record<LogLevel, number>>
export function isLevelEnabled(level: LogLevel, threshold: LogLevel): boolean
export function toLogRecord(level: LogLevel, message: string, fields: LogFields | undefined, at: string): LogRecord
export function normalizeLogFields(fields: LogFields | undefined): Record<string, unknown>
export function safeLogValue(value: unknown): unknown
export function errorFieldsOf(error: unknown): Record<string, unknown>
export function logError(logger: Logger, message: string, error: unknown, fields?: LogFields): void
```

三条硬判据（都对应过真实缺陷）：

1. **保留字 `at` / `level` / `message` 由出口决定**。旧实现把 `...fields` 展开在固定键
   之后，调用方传 `{ level: 'fake' }` 就能把日志分到错档，且没有任何报错。
2. **字段必须可序列化**。`BigInt` 与循环引用都让 `JSON.stringify` 抛 `TypeError`，
   日志会把调用方（采集循环、启动路径）一起带走。现在分别转成十进制字符串与
   `[Circular]`。
3. **`Error` 展开成 `errorName` / `errorMessage` / `errorStack`（有 `code` 时加
   `errorCode`）**。`JSON.stringify(new Error('x'))` 是 `{}`，这是「启动失败只打出一个
   `TypeError`」的根因。

### 后端落点（`backend`）

```ts
import { createStdoutLogger } from '@zjarlin/platform-logger/backend'

const logger = createStdoutLogger({ level: 'info' })
logger.info('后端启动完成', { pid: process.pid })
// stdout: {"at":"…","level":"info","message":"后端启动完成","pid":4242}
logger.error('启动失败', errorFieldsOf(error))
// stderr（error 单独走 stderr，便于只收错误的告警通道）
```

`createStdoutLogger({ level, now, writeOut, writeErr })` 内部就是
`createLogger(level, sink)` 加一个 sink：补 `at`、`stringifyLogRecord`、`error` 走 stderr。
`now` / `writeOut` / `writeErr` 是测试与嵌入式宿主的接缝（契约用例捕获 stdout 靠它，
不必 monkey-patch `process`）。

### 前端落点（`console`）

```ts
import { createConsoleLogger } from '@zjarlin/platform-logger/console'

const logger = createConsoleLogger({ level: 'warn', prefix: 'host' })
logger.warn('路由计划有一条告警', { path: '/system' })
```

字段以**对象**交给 DevTools（可展开），不是 JSON 字符串；`prefix` 是纯文本，
不用 `%c` 样式 —— 同一份代码在 `node:test` 里也要能跑。`createConsoleLogger` 内部是
`createLogger(level, sink)` 加一个 sink：加前缀、按档位调 `console.*`，
**不重复**判档与归一。

字段归一走同一个 `normalizeLogFields`，所以**保留字在两个落点都会被剔除**：
`logger.warn('x', { level: 'error' })` 在 DevTools 里也不会多出一个冒名的 `level`。
与后端唯一有意的差别是**不写 `at`**：控制台每行自带时刻，再塞一个只会让人误以为
那是服务端时间；`at` 是采集端的排序键，只有 NDJSON 落点需要。
字段全被剔除时不传第二个参数（`console.info('x')` 而不是 `console.info('x', {})`）。

## 与相邻模块的分工

| 场景 | 用哪个 | 为什么 |
| --- | --- | --- |
| 后端进程 / worker 的结构化日志 | `platform-logger/backend` | NDJSON 可被采集端按行切分 |
| 浏览器里的运行期日志 | `platform-logger/console` | 没有 `process`，只能走 console |
| HTTP 访问日志的字段与脱敏 | `@zjarlin/platform-http/backend` | 那是路由层的知识：请求头白名单、请求体摘要、敏感键 |
| 审计日志（访问 / 错误 / 登录 / 操作四张表） | `@zjarlin/system-logger-ui/backend` | 那是**业务数据**，要落库、要分页、要导出 |
| PLC 驱动日志 | `plc4x-ts` 的 `PlcLogger` | 领域端口：要带结构化地址与驱动上下文 |

## 验证

```bash
cd studio/packages/common/infra/platform-logger
node --test 'tests/**/*.test.mjs'
../../../../node_modules/.bin/tsc --noEmit -p tsconfig.json
../../../../node_modules/.bin/tsc --noEmit -p tsconfig.browser.json
```

宿主侧另有一条边界用例（`ui/test/platform-logger-boundary.test.mjs`）：它钉住
「`shared/` / `frontend/` 不 import `backend/`」「`ui/src` 与任何 `frontend/` 不 import
`@zjarlin/platform-logger/backend`」与「两个落点入口的 `export *` 对称」。这条判据不能
用包清单的 `exports` 代替 —— 别名表（Vite / tsconfig / 门禁）绕过 `exports`，
按包根拼路径照样能指到那个文件，而症状只在浏览器里是 `process is not defined`。

`tsconfig.json` 的 `types` 只含 `node`（`tsc` 自己要读 `process` 的类型才能检查
`backend/`），但 `shared/` 与 `frontend/` 另有一道**无 Node 类型**的判据：
把这两半单独交给一个 `types: []` 的 program，编译必须为 0 —— 证明它们没有偷用
Node 内置。字段归一与落点行为各有一组用例（`tests/contract.test.mjs` /
`tests/sinks.test.mjs`）。
