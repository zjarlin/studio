# @zjarlin/system-sms-ui

系统短信的**后端 + 共享契约**包。短信渠道、模板、日志的旧页面与弹窗见[系统管理旧页面源码归档](../../../docs/finished/system-handwritten-pages/README.md)。

## 保留的部分

| 出口 | 内容 |
| --- | --- |
| `./backend` | `/system/sms-channel`、`/system/sms-template`、`/system/sms-log` 与渠道回调 |
| `./controllers` | 后端组合根收集的 Controller 清单 |
| `./shared` | `SmsChannelService` / `SmsTemplateService` / `SmsLogService` 与 VO |
| `./di` | 共享服务的默认 HTTP 实现 |

## 当前消费者

- `backend-ts`：Controller 与短信投递链路；
- `@zjarlin/system-auth`：登录短信验证码（`SmsService` / `SmsReadService`）；
- `@zjarlin/iot-alert-ui`：告警配置通过本包 `shared` 读取短信模板（`SmsTemplateService`）。

## 验证

```bash
cd studio/packages/system/system-sms && bun run typecheck
cd studio/packages/system/system-sms && bun test tests
```
