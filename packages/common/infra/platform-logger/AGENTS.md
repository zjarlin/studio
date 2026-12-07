# platform-logger 约定（包级）

## 归属与边界

- 本包是**前后端唯一一套日志抽象**：契约 + 实现（`shared/core.ts` 的
  `createLogger(level, sink)`）+ 两个 sink 适配器。不做脱敏、不做采集上报、不做审计落库。
- **判档 / 字段归一 / 四档分派只许有一份**，就在 `shared/core.ts`。`backend/stdout.ts` 与
  `frontend/console.ts` 只写 `(level, message, fields) => void` 的 sink（补 `at` 或前缀），
  **不许**自己 import `isLevelEnabled` / `normalizeLogFields`，也不许各写一个 `emit` ——
  两份的漂移不会报错，只会让「调高档位反而更吵」或「同一字段两边不同名」。这条由
  `ui/test/platform-logger-boundary.test.mjs` 与 `tests/sinks.test.mjs` 的跨落点一致性用例守。
- `shared/` 必须保持**零 Node 依赖**：不许出现 `process` / `Buffer` / `node:*` /
  `window` / `document`。判据是 `tsc -p tsconfig.browser.json`（`types: []`）必须为 0，
  它就在 `bun run typecheck` 里。
- `backend/` 可以用 `process`；`frontend/` 只可以用 `console`。前端**不得** import
  `./backend`，后端也**不得**为浏览器产物引用 `./frontend`。两个落点共享的只有
  `shared/`，任何「为了少写一个函数」而跨边界的 import 都会让浏览器产物在求值期
  `ReferenceError`（宿主 `vite.config.ts` 只把 `process.env` 置成 `{}`，不注入 `process`）。
- 两个落点入口（`backend/index.ts` / `frontend/index.ts`）都写 `export * from "../shared"`，
  **不要**在某一侧手抄类型或 `logError`。缺了那一行的症状是「换一边用就编译不过」，
  处理方式会变成在调用点再抄一份 `errorName`，然后演化出第二套字段。
- `ConsoleLoggerOptions` 只属于前端、`StdoutLoggerOptions` 只属于后端。名字不能复用：
  两个同名接口会让「我只改了前端那个」在类型层完全看不出来（曾经后端那份就叫
  `ConsoleLoggerOptions`，而它写的是 stdout）。

## 改契约时的四条硬约束

1. **保留字不可让步**：`at` / `level` / `message` 永远由出口写，调用方的同名字段必须被丢弃。
   它们分别是排序键、分档键、检索列。
2. **字段归一必须安全**：任何进入日志的值都要能序列化。`BigInt` → 十进制字符串，
   循环引用 → `[Circular]`，`Error` → 展开，超深 → `[MaxDepth]`。不接受「调用方自己保证」。
3. **不加第五档**。只用 `debug` / `info` / `warn` / `error`：运维面板与采集规则按四档配置，
   多一档意味着所有下游都要改。
4. **工厂而不是单例**。`createStdoutLogger()` / `createConsoleLogger()` 每次返回独立实例；
   不要加模块级 `export const logger = …`，那会让测试无法替换写入点、也会让两个宿主
   共享同一个档位。

## 验证

```bash
cd studio/packages/common/infra/platform-logger
node --test 'tests/**/*.test.mjs'
tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.browser.json
```

改完还要跑调用方：

```bash
cd backend-ts && bun run typecheck && bun test tests/app/host-request-log.test.ts
cd ui && node --import ./scripts/scada/register-dependencies.mjs \
  --test test/platform-logger-boundary.test.mjs
```

第一条断言宿主日志确实是可解析的 NDJSON；第二条钉住「前端不 import `backend/`」
与「两个入口的 `export *` 对称」。别名表（Vite / tsconfig / 门禁）绕过包清单的
`exports`，所以这条边界只能靠用例守，不能靠清单守。
