# plugin-loader Agent 使用指南

`@zjarlin/plugin-loader` 是**运行期插件装载的机制层**：模块解析锚点、outer/inner 双 Fiber 条目、
配置变更报告与 volatile 对比。它不含任何业务插件，不认识插件市场、数据库、Vue、路由。

## 职责边界

**这个包回答三个问题，只回答这三个：**

1. 「`import('@zjarlin/xxx')` 在编译产物里该去哪个目录找包？」→ `createModuleAnchor()`（`./backend`）；
2. 「依赖消失再回来，插件怎么自动重建？装载失败了怎么重试？」→ `createPluginEntry()`（`.` / `./shared`）；
3. 「改一个配置字段要不要重挂整个插件？」→ `configDiff()` / `equalExceptVolatile()` / `applyVolatile()`（`.` / `./shared`）。

**它不做的事（做了就是越界）：**

- **不实现插件市场**：条目只提供 `phase` / `error` / `whenReady()` / `retry()` / `updateConfig()`。
  授权、购买、分类、卡片、URL 参数都是市场的事。
- **不认识配置文件**：Cordis loader 里那一整套插值、`disabled` 表达式、拦截器补丁在这里一条都没有 ——
  我们没有配置文件，那些只会变成没有调用方的死路径。
- **不碰数据库**：`EntryChange` 只是**变更的形状**。落表是
  `@zjarlin/system-plugin-registry/backend`（Service、Controller 与
  `runtime_plugin` 持久化端口），本包不持有任何表结构或方言分支。
- **不校验配置**：本包比的是**原始输入**，不 `schema.parse()`、不补默认值。默认值属于插件自己的 zod schema。

## 真实入口

| 子路径 | 文件 | 能不能进浏览器 |
| --- | --- | --- |
| `.` / `./shared` | `shared/index.ts` | **能**。零 `node:` 导入（`grep -c 'node:' shared/**/*.ts` 为 0） |
| `./backend` | `backend/index.ts` | 不能。读写 `.plugins/` 目录、`node:fs`、`node:path` |

默认入口选 `shared/` 不是随意的：前端插件市场（`@zjarlin/plugin-market`）直接
`import '@zjarlin/plugin-loader'` 拿 `createPluginEntry`。**不要**把 `backend/` 的导出并进默认入口 ——
那会让浏览器产物整片失败，而失败点是「某个 `node:fs` 无法打包」，看起来像构建设置坏了。

## 公共 API

### 条目（`.` / `./shared`）

| 导出 | 说明 |
| --- | --- |
| `createPluginEntry(ctx, options)` | 在 `ctx` 下创建一条插件条目。**同步返回**，不要 await 它的返回值 |
| `PluginEntry.phase` | `pending` / `loading` / `active` / `failed` / `unloading` / `disposed` |
| `PluginEntry.whenReady()` | 等「本代有结论」：`active` / `failed` / `pending` / `disposed`。**不** reject |
| `PluginEntry.retry()` | 丢弃当前这一代重新装载；已 `dispose()` 时抛错 |
| `PluginEntry.updateConfig(next)` | 返回 `{ mode: 'noop' \| 'volatile' \| 'remount', diff }` |
| `PluginEntry.dispose()` | 幂等 |
| `PluginEntryOptions.inject` | 依赖门。依赖不满足时**连 `load()` 都不跑** |

最小示例：

```ts
import { createPluginEntry } from '@zjarlin/plugin-loader'

const entry = createPluginEntry(ctx, {
  id: 'iot-device/runtime',
  inject: ['tgm-ext'],                    // 依赖门：库没就绪就不去拉 chunk
  load: () => import('./device-plugin'), // 每一代都会重新执行
  config: { pollIntervalMs: 5000 },
  volatilePaths: [['pollIntervalMs']],   // 这些路径改了就地写，不重挂
  onChange: (current) => console.log(current.id, current.phase, current.error),
})

await entry.whenReady()  // 'active' | 'failed' | 'pending' | 'disposed'
```

### 配置差异（`.` / `./shared`）

| 导出 | 说明 |
| --- | --- |
| `configDiff(prev, next, volatilePaths?)` | `{ ordinary, volatile }` 两组变更路径 |
| `equalExceptVolatile(prev, next, volatilePaths?)` | `ordinary.length === 0` |
| `applyVolatile(target, next, volatilePaths?)` | 就地写入；返回 `{ applied, missing }` |
| `describeConfigDiff(diff)` | 一行中文，日志里比 JSON 好读 |
| `EntryChange` / `EntryShape` / `entryChangeKind()` / `entryChangeRow()` | 变更报告的**唯一**形状与判据 |

### 解析锚点（`./backend`）

| 导出 | 说明 |
| --- | --- |
| `createModuleAnchor({ dir, fallbackResolve? })` | `{ dir, helperFile, resolve(spec), import(spec, { fresh? }) }` |
| `PluginModuleNotFoundError` | 保留 `code: 'ERR_MODULE_NOT_FOUND'`，消息点名插件目录 + 锚点文件 + 建议命令 |
| `moduleAnchorExists/Dir/PackagePath()`、`forgetModuleAnchor()` | 目录与缓存管理 |

## 生命周期：三条实测出来的硬约束

这三条**不是设计偏好**，是探针跑出来的事实（`Bun 1.4.2` + `cordis 4.1.0`）。
改这里之前先读 `shared/entry/index.ts` 文件头的表。

1. **outer 绝不能 await inner。** await 会把 inner 的启动失败变成 outer `FAILED`，而 `FAILED` 的 fiber
   在依赖变化时**不会**重新激活 —— 症状是「插件市场里那条目一直红着，点重装没反应」，
   与依赖、网络都无关。不 await 则 outer 保持 `ACTIVE`、inner `FAILED`，依赖重来可重建。

2. **`load()` 抛错必须 catch 后 return，不要 rethrow。** 抛出去同样让 outer `FAILED` 并永久钉死。
   正确做法：记 `loadError`、`notify()`、正常返回 —— 对外由 `phase` 呈现 `failed`。

3. **`ctx.plugin()` 返回的不是 Fiber。** 它是 `Object.create(fiber)` 的包装对象（只有 `then` 是自有属性），
   而 `internal/status` 发的是原型上的**真 fiber**。写成 `fiber === outer` 恒为假，
   症状不是报错而是**状态迁移一次都不通知**：依赖消失后条目停在 `active`、卡片还写「运行中」。
   用 `sameFiber()`（`===` 或原型链）。

## 错误处理

- `whenReady()` **不会 reject**。失败原因在 `entry.error` 上；调用方要展示它。
  用 reject 会逼调用方把「插件失败」和「我们自己的 bug」写进同一个 `catch`。
- `retry()` 在已 `dispose()` 时**抛错**（`插件条目已卸载，不能重试`）：
  静默什么都不做会让「点重装」看起来没反应。
- `onChange` 回调抛错被吞掉。观察者的 bug 不该让插件停在半路。
- `PluginModuleNotFoundError` 的 `code` 保留 `ERR_MODULE_NOT_FOUND`：调用方可能靠它区分
  「插件目录里没这个包」与「包自己内部缺依赖」，后者不该被包装。

## 为什么不直接用 `@cordisjs/loader`

| 理由 | 证据 |
| --- | --- |
| Node-only | 用了 `node:module` 的 internal loader + `node:fs`，前端市场装不了 |
| 符号在 4.1 → 4.2 改名 | `Service.config` → `metadata`、`ctx.root` → `ctx[Context.root]` |
| peer 钉死 | `@deepseek-ai/cordis-plugin-loader@1.1.0` 的 peer 是 `~4.1.0` |

装进来等于把「升级 Cordis」与「插件系统能不能跑」绑在一起。我们需要的那约 120 行已经在这里，
按「编译期插件 + monorepo」这套既定形态写，没有配置文件那一层重量。

## Bun 的解析缓存（为什么必须有 `bare.ts`）

实测（`/tmp/negcache2`、`/tmp/nc3`、`/tmp/nc7`）：

- **Bun 1.4.5 缓存解析失败**（1.4.5 上复测仍成立），粒度是**目录扫描**：`import.meta.resolve` / `createRequire().resolve` /
  `Bun.resolveSync` 全都「先失败、装好包再试仍失败」。**先 `stat` 预检也没用**（预检不调用 Bun，
  救不了之后那次调用）；`?query` 也救不了。**Node 不缓存失败。**
  → 这是必须自己按 `package.json` 的 `exports` 解析裸包名的硬理由，否则「运行期装插件」核心场景失效。
- **Bun 缓存解析成功**：包被删掉后仍返回旧 URL、`import` 拿到旧模块；文件内容改了同一 URL 也拿旧模块。
  `?query` 能刷新。→ `import(spec, { fresh: true })` 会加 query，并在解析后校验目标文件存在。

helper 文件（`.plugins/resolve.mjs`）的价值不是「编译产物 import 会失败」（Bun 会按 cwd 解析），
而是**把锚点从 cwd 挪到显式目录 + 报错可读**：`createRequire(import.meta.url)` 锚在编译期路径，换机失效。

## 验证

```bash
cd studio/packages/common/infra/plugin-loader
bun test tests          # 28 pass（含真 Cordis 上下文的双 Fiber 用例）
bun x tsc --noEmit -p tsconfig.json
```

用例都在**真 Cordis 上下文**里跑，不用 stub 替掉 Cordis —— 要钉的是「生命周期事实」，
stub 之后全部变成「我们以为 Cordis 会这么做」，而文件头那张表正是花三轮实测才填出来的。

消费方回归：

```bash
cd ui && bun x --no-install vitest run --config vitest.catalog.config.ts test/market-starter.test.ts
cd backend-ts && bun test tests/database/plugin-registry-persistence.test.ts
```

## 目录

```
shared/entry/      双 Fiber 条目（纯 Cordis 语义，浏览器可用）
shared/reload/     configDiff / equalExceptVolatile / applyVolatile
shared/change/     EntryChange / EntryShape / entryChangeKind / entryChangeRow
backend/anchor/    moduleAnchor（.plugins/resolve.mjs）+ bare.ts（自己解析裸包名）
tests/             bun:test，全部在真 Cordis 上下文里
```
