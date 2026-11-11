# iot-scada

负责 IoT scada 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-scada`。


## 项目资产与运行态动作

- 资产类型统一走 `iot_scada_asset`：`SCREEN`、`VARIABLE`、`FUNCTION`、`DASHBOARD`、`FLOW`、`SCRIPT`、`SYMBOL`、`CONTROL_LOGIC`、`API`。
- `API` 是 Postman 式接口资产：`{ method, url, headers, body, description }`，URL/头/体支持 `{{name}}` 占位；画面事件 `HTTP_REQUEST` 用 `apiKey` 引用，运行态由 `ScadaActionService.requestApi` 读取已保存修订并交给 `OnlineOpenApiCaller.call`。
- 在线调用的形状校验、插值与发送是独立包 `studio/lib/common/online-openapi`（前端对应 `studio/packages/common/online-openapi`，`@zjarlin/online-openapi-ui`）。组态只保留 `ScadaHttp*` 的 `typealias` 别名消费它，不再自己维护 HTTP 策略。
- 网络策略在 `impl-online-openapi-ktor`：本站 origin（`app.publicBaseUrl`）自动放行并注入调用者令牌，其它地址只允许 `app.onlineOpenApi.allowedOrigins` 里的精确 origin；未装配网关时默认拒绝。`SET_STATE` 与 `visibleWhen` 是画面级状态总线，不写入资产内容。
