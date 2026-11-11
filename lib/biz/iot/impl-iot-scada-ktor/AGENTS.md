# IoT SCADA Ktor Starter 维护指南

## 职责边界

- 只负责把 `studio/lib/biz/scada` 与 `studio/lib/biz/iot/iot-scada` 的运行态接到 Ktor 宿主：设备读写、HTTP 动作策略、变量调度；装配能力由 iot-scada 的 iot-assembly 依赖提供。
- 不实现协议、不解析画面、不做项目授权；那些留在 `lib/biz/scada` 与 `lib/biz/iot`。
- 宿主应用（`backend`）只保留启动类与 `ApplicationGraph`，不再拥有自己的 `scada` 包。

## 配置

唯一配置入口是 `ScadaHostConfigSpi`；实现类 `ApplicationConfigScadaHostConfigSpi` 读取
`app.application-config` 属性里的 Ktor 配置，环境变量优先。新增配置项必须同时：

1. 在 `ScadaHostConfigSpi` 声明语义与默认值；
2. 在宿主 `config/common.yaml` 用 `$ENV:默认值` 占位符写明（唯一默认值来源）；
3. 在本文件与 `README.md` 的表格登记键名、环境变量与默认值。

禁止在代码里硬编码 origin、开关或超时。

## 安全边界

- `HTTP_REQUEST` 只接受无凭据、无路径、无查询的精确 HTTP(S) origin；不跟随重定向，请求/响应体各限 64 KiB。
- 本站 origin（`app.publicBaseUrl`）始终放行，并在请求未自带 `Authorization` 时注入当前调用者令牌：
  接口资产因此不保存凭据，被调接口仍按调用者权限复核。其它地址必须显式列入
  `app.onlineOpenApi.allowedOrigins`（`ONLINE_OPENAPI_ALLOWED_ORIGINS`），且永远收不到调用者令牌。
  实现位于 `studio/lib/common/online-openapi/impl-online-openapi-ktor`，本模块不再自带网关。
- 设备读写必须走 `AssemblyReader` 的装配配置，不在流程里复制连接参数；坏质量显式抛错，不返回零值。
- 数据库未启用时变量运行态不启动，避免无持久化的空转。

## 验证

```shell
./kotlin build -m impl-iot-scada-ktor -m backend
./kotlin test -m impl-iot-scada-ktor
```
