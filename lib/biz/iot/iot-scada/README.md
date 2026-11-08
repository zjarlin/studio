# iot-scada

负责 IoT scada 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-scada`。


## 项目资产与运行态动作

- 资产类型统一走 `iot_scada_asset`：`SCREEN`、`VARIABLE`、`FUNCTION`、`DASHBOARD`、`FLOW`、`SCRIPT`、`SYMBOL`、`CONTROL_LOGIC`、`API`。
- `API` 是 Postman 式接口资产：`{ method, url, headers, body, description }`，URL/头/体支持 `{{name}}` 占位；画面事件 `HTTP_REQUEST` 用 `apiKey` 引用，运行态由 `ScadaActionService.requestApi` 读取已保存修订并交给 `ScadaHttpActionGateway.send`。
- HTTP 网关只允许 `app.scada.httpAction.allowedOrigins` 里的精确 origin；未装配网关时默认拒绝。`SET_STATE` 与 `visibleWhen` 是画面级状态总线，不写入资产内容。
