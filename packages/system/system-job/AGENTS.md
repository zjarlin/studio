# 全局任务包维护

本包提供 `JobRuntime`、`MemoryJobStore` 与 `JobProgress.vue`。它不绑定数据库、HTTP、Vue 或 Cordis：
宿主通过 `JobStore`、`std:jobs` 与 `onLifecycle` 接线。

## 修改判据

- 新增状态、阶段字段或快照字段时，同步 `shared/contract.ts`、`MemoryJobStore`、宿主 `JobStore`、
  前端 `JobProgress.vue` 与测试；只改一边会出现「运行时写、存储丢、UI 看不到」。
- 进度只能由 handler 通过 `progress` / `done` 上报；不要在运行时里按时间伪造进度。
- 大体积输入必须走 `saveInput`，不得塞进 `JobSnapshot`；列表与轮询默认不加载输入。
- 取消必须基于 `AbortSignal`；handler 不响应 signal 时，运行时只能标记 cancelled，不能强杀异步代码。
- `onLifecycle` 回调失败只告警，不影响任务状态；操作日志缺失不能反过来让任务失败。

## 验证

```sh
cd studio
bun test packages/system/system-job/tests
bunx tsc --noEmit -p packages/system/system-job/tsconfig.json
```

客户图纸、令牌、连接凭据不得进入任务快照、日志或测试夹具。
