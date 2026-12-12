# @zjarlin/system-message-ui

系统消息的**后端 + 共享契约**包。公告、站内信模板、站内信消息和我的站内信的旧页面与弹窗见[系统管理旧页面源码归档](../../../docs/finished/system-handwritten-pages/README.md)。

## 保留的部分

| 出口 | 内容 |
| --- | --- |
| `./backend` | `/system/notice`、`/system/notify-template`、`/system/user-message` 的读写服务与路由 |
| `./controllers` | 后端组合根收集的 Controller 清单 |
| `./shared` | `NoticeService` / `NotifyTemplateService` / `NotifyMessageService` 的 HTTP 契约与 VO |
| `./di` | 共享服务的默认 HTTP 实现 |

## 当前消费者

- `backend-ts`：Controller 由 `controllers.generated.ts` 装载；
- `@zjarlin/iot-alert-ui`：告警配置通过本包 `shared` 读取站内信模板（`NotifyTemplateService`）。

## 验证

```bash
cd studio/packages/system/system-message && bun run typecheck
cd studio/packages/system/system-message && bun test tests
```
