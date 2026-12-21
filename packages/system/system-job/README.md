# 全局异步任务（@zjarlin/system-job）

底座级的任务运行时与进度组件。宿主把 `JobRuntime` 挂到 `std:jobs`，插件按 `kind` 注册 handler；
任务创建后立即返回 `jobId`，执行、阶段进度、日志、结果、取消与过期都在后台完成。

## 能力

| 能力 | 说明 |
| --- | --- |
| 异步执行 | `create()` 只落快照并入队，HTTP 请求不必等执行完成 |
| 阶段进度 | handler 声明阶段并上报阶段内百分比，运行时折算总进度 0–100 |
| 可观测性 | 快照包含状态、阶段时间线、日志（默认保留 200 条）、错误与结果；可 `list` / `metrics` / `subscribe` |
| 取消 | queued 直接取消；running 通过 `AbortSignal` 中止，handler 必须响应 signal |
| 大输入 | `input` 走 `saveInput` 单独存放，快照只留 `hasInput`，列表/轮询不背 MB 级内容 |
| TTL | 快照默认 1 小时、输入默认 30 分钟；存储负责过期 |
| 操作日志 | `onLifecycle` 回调提供 created/started/succeeded/failed/cancelled，宿主接到 `std:operation-log` |

## 后端用法

```ts
import { JobRuntime } from '@zjarlin/system-job/backend'

const jobs = new JobRuntime(store, {
  concurrency: 2,
  onLifecycle: ({ event, job }) => recordOperation(job.owner, principal, {
    action: `${job.title}：${event}`,
    target: job.id,
    bizId: job.id,
    detail: { percent: job.percent, stage: job.stage, error: job.error?.message },
  }),
})

jobs.register({
  kind: 'demo.analyze',
  title: '示例分析',
  stages: [
    { key: 'read', title: '读取' },
    { key: 'write', title: '写入' },
  ],
  async run(input, context) {
    await context.progress('read', 50, '读取中')
    await context.done('read')
    if (context.signal.aborted) throw new Error('cancelled')
    await context.log('info', '开始写入')
    await context.done('write')
    return { ok: true }
  },
})

const job = await jobs.create({
  kind: 'demo.analyze',
  title: '分析示例',
  owner: 'std-plugin-demo',
  tenant: 't1',
  user: 'u1',
  input: JSON.stringify({ file: 'demo.dxf' }),
})
```

## 前端用法

```vue
<script setup lang="ts">
import JobProgress from '@zjarlin/system-job/frontend/components/JobProgress.vue'
</script>

<JobProgress :job="job" @cancel="cancel" />
```

组件只消费快照，不自己轮询；宿主/插件用轮询或订阅把最新 `JobSnapshot` 传进来。

## 存储

- `MemoryJobStore` 只用于测试与无数据库宿主；多实例生产必须实现 `JobStore`，放到共享表/缓存。
- 快照与输入分开存；输入过期后 `hasInput` 仍为 true，但 `getInput` 返回 `null`，handler 应把它当成失败而不是空输入。

## 验证

```sh
cd studio
bun test packages/system/system-job/tests
```

## 边界

- 不负责 HTTP 路由、鉴权、SSE、数据库迁移；这些属于宿主。
- 不替 handler 做重试；需要重试的 handler 自己实现幂等与重试，或由宿主再创建任务。
- 不做分布式锁：同一 `jobId` 只应由一个运行时执行。
