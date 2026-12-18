# @zjarlin/online-coding

在浏览器里写 TypeScript，**保存即部署**。每个 val 是一个独立可部署单元：

| 能力 | 说明 |
| --- | --- |
| 触发 | `http`（独立 URL `/v/:id`）或 `cron`（五段 cron / `@hourly` / `@every 60`） |
| 存储 | 每个 val 一个独立 SQLite，代码里 `ctx.sql` 直接用 |
| 密钥 | 每个 val 自己的键值对，代码里 `ctx.env.KEY` |
| 版本 | 每次保存是一个新版本，可一键回滚，历史线性可审计 |
| 日志 | 用户代码里的 `ctx.log()` 直接进平台日志，界面实时看 |
| 编辑器 | 内置单文件编辑器，零外部依赖，内网也能开 |

它是**内核**：不监听端口、不读环境变量、不猜路径。端口、数据目录由宿主注入。

## 跑起来

```bash
bun run start          # 默认 http://localhost:3210
```

或者自己接：

```ts
import { createOnlineCoding } from '@zjarlin/online-coding'

const coding = createOnlineCoding({
  dbPath: './.online-coding/platform.sqlite',
  dataDir: './.online-coding',
  timeoutMs: 10_000,
})

await coding.restore()                              // 恢复所有启用的 cron
Bun.serve({ port: 3210, fetch: coding.handle })      // 或挂到你已有路由的前缀上
process.on('SIGTERM', () => void coding.close())
```

## 用户代码契约

**http 型** —— 有独立 URL，`/v/<id>`：

```ts
export default async function (request: Request, ctx: ValContext) {
  ctx.sql.run('CREATE TABLE IF NOT EXISTS hits (id INTEGER PRIMARY KEY, at INTEGER)')
  ctx.sql.run('INSERT INTO hits (at) VALUES (?)', Date.now())
  const row = ctx.sql.get<{ n: number }>('SELECT COUNT(*) AS n FROM hits')

  return Response.json({ path: new URL(request.url).pathname, hits: row?.n ?? 0 })
}
```

**cron 型** —— 没有公开 URL，按计划跑：

```ts
export default async function (ctx: ValContext) {
  const token = ctx.env.API_TOKEN          // 每个 val 自己的密钥
  ctx.log('开始同步')
  // ... 干活
  ctx.log('同步完成')
}
```

`ctx` 只有四个成员：`log` / `sql` / `env` / `val`。没有 `fs`、没有 `process`、没有 `require`。

## HTTP API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 编辑器 |
| GET | `/api/health` | 存活与 val 数量 |
| GET | `/api/vals` | 列表 |
| POST | `/api/vals` | `{ id, name?, trigger?, schedule?, code? }`，不给 code 就用模板 |
| GET | `/api/vals/:id` | 含当前源码 |
| PUT | `/api/vals/:id` | `{ code?, name?, schedule?, enabled? }`，带 code 即发布新版本 |
| DELETE | `/api/vals/:id` | 连代码、日志、密钥一起删 |
| GET | `/api/vals/:id/revisions` | 版本列表 |
| POST | `/api/vals/:id/rollback` | `{ revision }`，把旧版重新发布成新版本 |
| POST | `/api/vals/:id/run` | 手动跑一次（http / cron 都行） |
| GET | `/api/vals/:id/logs?limit=` | 该 val 的日志 |
| GET | `/api/logs?limit=` | 全局日志 |
| GET | `/api/vals/:id/secrets` | 只回键名，值不返回 |
| PUT | `/api/vals/:id/secrets` | `{ key, value }` 新增或更新 |
| DELETE | `/api/vals/:id/secrets/:key` | 删除 |
| ANY | `/v/:id` | 公开调用 http 型 val |

回滚是「重新发布」而不是「移动指针」：历史保持线性，任何一次线上行为都能在 revisions 表里对上号。

## 给 agent 用

整套能力都在 `/api` 上，没有额外步骤：agent 拿到一个 JSON 就能 `POST /api/vals` 建 val、
`PUT` 改代码、`POST /run` 验证。等于把"写代码 → 部署 → 调用"压成三个 HTTP 请求。

## 宿主动作适配

`createOnlineCodeActionGateway(coding)`（导出路径 `@zjarlin/online-coding/action`）把当前发布版本适配为低代码插件可注册的 `host:action` 服务。动作请求包含绑定标识、按钮输入与宿主登录主体；身份通过请求头传入，页面元数据只保存代码制品标识，不保存源码。

## 已知限制

1. **Worker 不是安全边界**。`resourceLimits` 在 Bun 下不生效，内存上限得靠子进程 + `ulimit` 或 cgroup。只跑自己写的代码时够用；陌生代码请换执行器。
2. **超时靠 terminate**。`while (true)` 会被强杀，但杀之前那个核是被占满的。
3. **cron 只到分钟粒度**，`@every` 最小 5 秒；只在宿主进程存活时生效。
4. **每 val 一个 SQLite 文件**，没有跨 val 事务。要共享数据就在单个 val 里做，或自己接外部库。
5. **内置编辑器不是产品 UI**。零依赖 textarea，为「内网无外网也能改」而存在；正式界面换成 Monaco，把 `shared/contract.ts` 的类型通过 `addExtraLib` 注入即可获得补全。

## 测试

```bash
bun test
bun run typecheck
```
