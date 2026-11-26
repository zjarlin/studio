# iot-scada

负责 IoT scada 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-scada`。


## 租户资产与运行态动作

- 资产类型统一走 `iot_scada_asset`：`SCREEN`、`VARIABLE`、`FUNCTION`、`DASHBOARD`、`FLOW`、`SCRIPT`、`SYMBOL`、`CONTROL_LOGIC`、`API`。
- `API` 是 Postman 式接口资产：`{ method, url, headers, body, description }`，URL/头/体支持 `{{name}}` 占位；画面事件 `HTTP_REQUEST` 用 `apiKey` 引用，运行态由 `ScadaActionService.requestApi` 读取已保存修订并交给 `OnlineOpenApiCaller.call`。
- 在线调用的形状校验、插值与发送是独立包 `studio/lib/common/online-openapi`（前端对应 `studio/packages/common/components/online-openapi`，`@zjarlin/online-openapi-ui`）。组态只保留 `ScadaHttp*` 的 `typealias` 别名消费它，不再自己维护 HTTP 策略。
- 网络策略在 `impl-online-openapi-ktor`：本站 origin（`app.publicBaseUrl`）自动放行并注入调用者令牌，其它地址只允许 `app.onlineOpenApi.allowedOrigins` 里的精确 origin；未装配网关时默认拒绝。`SET_STATE` 与 `visibleWhen` 是画面级状态总线，不写入资产内容。

## 图元源码包持久化

HTML 图元可同时保存 `html.source` 编译产物、旧 `html.vueSource` 与可编辑的 `html.sourcePackage`。源码包 version 固定 1，包含 Vue 入口、声明的 vue/echarts 依赖和原文文件集；最多 128 文件、单文件 128 KiB、总源码 768 KiB，字节按 UTF-8 计算，资产总限额仍为 4 MiB。原文直接随 JSON 资产持久化，后端仅验证，不编译或执行；具体路径与字段约束见 [AGENTS.md](AGENTS.md)。
