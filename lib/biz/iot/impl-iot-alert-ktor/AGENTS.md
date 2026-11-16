# IoT 告警推送维护指南

## 职责边界

- 只把告警落库事件接到 WebSocket：广播器、`/iot/alarm-ws` 端点、连接策略。
- 不写告警业务：何时产生告警由 `iot-rule`（规则引擎）与 `iot-scada`（位号告警）决定，
  它们只依赖 `iot-contracts` 的 `IotAlarmEventPublisher`。
- 不做 REST 权限：告警通道是只读订阅，握手时按令牌校验身份，路由显式 `allowAnonymous`
  以免被 REST 鉴权插件按 HTTP 方法判权。

## 帧协议不得单方面改动

`app-event` 包裹格式、topic、事件类型与 `payload` 字段是浏览器与桌面共用的契约
（桌面由主进程原样转发原始文本）。字段增删必须同步：

1. `IotAlarmEvent`（`iot-contracts`）；
2. `IotAlarmSocketController.eventBody`；
3. `studio/packages/biz/iot-alert/src/views/iot/alert/alarm/alarmSocket.mjs` 与 `.d.mts`；
4. 本文件 README 的字段表与 `alarmSocket.test.mjs` 断言。

## 配置

`IotAlarmSocketConfigSpi` 是唯一入口，读取 `app.security.tokenValidation` 与 `app.admin.tenantId`，
默认值由宿主 `backend/src/main/resources/config/**/application.yaml` 提供，代码里不写死开关。

## 验证

```shell
./studio/kotlin test -m impl-iot-alert-ktor
./studio/kotlin build -m backend
```
