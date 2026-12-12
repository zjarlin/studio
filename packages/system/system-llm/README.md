# @zjarlin/system-llm-ui

LLM 的**共享 API 契约**包。模型服务商与提示词配置页依赖的 `/system/llm-config*` 端点尚未迁入 TS 后端。旧页面见[系统管理旧页面源码归档](../../../docs/finished/system-handwritten-pages/README.md)。

## 保留的部分

| 出口 | 内容 |
| --- | --- |
| `./shared` | `LlmService`、`LlmConfigApi`、`LlmPromptApi` 与 VO |
| `./di` | `LlmService` 的默认 HTTP 实现 |

## 当前消费者

- `backend-ts/tests/contracts/fullstack.test.ts`：进程内全栈契约探针。

未来若迁移 `/system/llm-config*` 端点，再重新引入页面；不要在本包恢复「只显示、请求必失败」的前端入口。

## 验证

```bash
cd studio/packages/system/system-llm && bun run typecheck
```
