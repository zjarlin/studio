# @zjarlin/plugin-loader

运行期插件装载的机制层，三件事：**模块解析锚点**（把 `import` 锚到显式目录而不是进程 cwd）、
**outer/inner 双 Fiber 条目**（依赖消失自动重建、装载失败可重试）、**配置变更报告与 volatile 对比**
（改一个字段不重挂整个插件）。纯 Cordis 语义，不含任何业务插件。

维护与扩展规则见 [AGENTS.md](./AGENTS.md)。

## 为什么单独成包

这三件事原先散在两处，且都有实测缺陷：

- **解析锚点**没有，于是 `import('@zjarlin/plugin')` 在编译产物里按**进程 cwd** 解析 ——
  开发机（cwd = 仓库根）能跑，部署后（cwd = 镜像工作目录）失败。而且 Bun 1.4.2 会
  **缓存解析失败**（按目录扫描粒度），所以「先失败、装好包再试」仍然失败 ——
  运行期装插件的核心场景直接失效。
- **双 Fiber** 没有，于是市场里 `install()` 在 `await fiber` **之前**就把 Fiber 塞进表里。
  插件自己在 `apply()` 里抛错之后，第二次 `install()` 在第一行就返回 —— 按钮从「重试」点成
  「已安装」，而实现一次都没跑起来。
- **volatile 对比**没有，于是改一个轮询间隔要把插件卸了重装，内存状态与正在进行的连接全丢。

## 公共 API

| 子路径 | 内容 |
| --- | --- |
| `.` / `./shared` | `createPluginEntry`、`configDiff` / `equalExceptVolatile` / `applyVolatile`、`EntryChange` 系列。**无 `node:` 导入，浏览器可用** |
| `./backend` | `createModuleAnchor` 与解析锚点工具。读写 `.plugins/` 目录 |

最小示例（前端市场里的一段真实用法）：

```ts
import { createPluginEntry } from '@zjarlin/plugin-loader'

const entry = createPluginEntry(ctx, {
  id: manifest.id,
  inject: manifest.inject,              // 依赖门：依赖不在时连 load() 都不跑
  config: manifest.config,
  load: async () => manifest.load ? await manifest.load() : manifest.plugin!,
  onChange: (current) => this.observeEntry(current),
})
this.entries.set(id, entry)
await entry.whenReady()                 // 'active' | 'failed' | 'pending' | 'disposed'
```

## 生命周期硬约束（实测，不是偏好）

1. outer **绝不能** await inner —— await 会把 inner 的启动失败变成 outer 永久 `FAILED`。
2. `load()` 抛错必须 catch 后 return —— rethrow 同样让 outer 永久钉死。
3. `ctx.plugin()` 返回的是 `Object.create(fiber)` 包装对象 —— 身份比较要用原型链。

三条的实测口径见 [AGENTS.md](./AGENTS.md) 的「生命周期」与 `shared/entry/index.ts` 文件头。

## 为什么不直接用 `@cordisjs/loader`

Node-only（前端装不了）、符号在 4.1 → 4.2 改名（`Service.config` → `metadata`）、
peer 钉死 `~4.1.0`。我们需要的那约 120 行已经在这里，按「编译期插件 + monorepo」写明，
没有配置文件那一层重量。

## 验证

```bash
cd studio/packages/common/infra/plugin-loader
bun test tests                              # 28 pass
bun x tsc --noEmit -p tsconfig.json
```
