# IoT 告警实时推送（Ktor）

把 `iot_fault_alarm` 的写入事件推给浏览器 / 桌面端的唯一通道。协议与天津现场既有的故障告警通道一致，
前端只需一份解析逻辑：

| 环节 | 约定 |
| --- | --- |
| 连接 | `GET {apiPrefix}/iot/alarm-ws?token=<accessToken>`（WebSocket 握手） |
| 订阅 | `{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}` |
| 心跳 | 文本 `ping` → 返回 `pong`（前端每 30s 一次） |
| 事件 | `{"type":"app-event","content":"{\"topic\":\"iot.fault-alarm\",\"type\":...,\"payload\":{...}}"}` |
| 事件类型 | `iot.fault-alarm.created` / `updated` / `recovered` / `subscribed` / `unsubscribed` |

`payload` 字段与告警配置表单同源：`id`、`tenantId`、`alarmLevel`、`alarmStatus`、`alarmType`、
`triggerSource`、`ruleCode/ruleName`、`deviceId`、`metricCode/metricName`、`metricValue`、
`thresholdValue`、`alarmContent`、`alarmTime`、`processStatus`。

## 组成

- `IotAlarmEventPublisher`（`iot-contracts`）：业务侧唯一依赖的发布端口，规则引擎与画面变量运行态只调它。
- `IotAlarmBroadcaster`：进程内热流（`MutableSharedFlow`，无订阅者即丢弃），写库成功后 `tryEmit`，不阻塞事务。
- `IotAlarmSocketController`：`/iot/alarm-ws`，按令牌里的租户过滤后推帧。
- `IotAlarmSocketConfigSpi`：连接策略，值只从宿主 YAML 读。

宿主在 `backend/module.yaml` 依赖 `//studio/lib/biz/iot/impl-iot-alert-ktor` 即完成装配。

## 认证与隔离

令牌走查询参数，因为浏览器和桌面的 WebSocket 构造函数都无法设置 `Authorization` 头。

- 生产（`app.security.tokenValidation=true`）：握手必须带有效令牌，过期或伪造一律关闭连接（`VIOLATED_POLICY`）。
- 开发（`tokenValidation=false`）：允许不带令牌握手，此时按 `app.admin.tenantId` 的开发身份过滤。
- 事件只投递给同租户会话；`tenantId` 为空的事件按全局事件广播。

## 前端与桌面

- 浏览器：`studio/packages/biz/iot-alert/src/views/iot/alert/alarm/useAlarmSocket.ts` 直连，`AlarmNotificationHost.vue`
  挂在管理端 `Layout.vue`，收到事件弹右上角通知（运行态展示页只订阅不打扰）。
- 桌面：渲染层 CSP 禁止直连 `ws://`，由 `desktop/alarm-events.cjs` 在主进程持有同一连接，
  经 `iotPlatformAlarm` 把原始帧转给渲染进程，解析与弹窗复用同一份代码。

## 验证

```shell
./studio/kotlin test -m impl-iot-alert-ktor
./studio/kotlin build -m backend
cd ui && pnpm build
node --test desktop/test/alarm-events.test.cjs
node --test studio/packages/biz/iot-alert/src/views/iot/alert/alarm/alarmSocket.test.mjs
```
