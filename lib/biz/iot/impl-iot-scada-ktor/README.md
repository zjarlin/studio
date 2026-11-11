# IoT SCADA Ktor Starter

把组态（SCADA）运行态接到 IoT 宿主的两处适配（设备读写、变量运行态），宿主只做装配，不写业务或网络策略代码：

- `IotScadaDeviceGateway`：`DEVICE_READ` / `DEVICE_WRITE` 节点接到设备装配页已保存的连接、点位与换算。
- `ScadaVariableStarter`：把 `ScadaVariableRuntime` 绑定到 Ktor 生命周期，关闭数据库时不启动。

`HTTP_REQUEST` 的网络策略已不属于本模块：`impl-online-openapi-ktor`（`studio/lib/common/online-openapi`）
提供 `OnlineOpenApiGateway` 的唯一实现，本模块只是在 `module.yaml` 里依赖它完成装配。
本站 origin（`app.publicBaseUrl`）始终放行并注入调用者令牌，其它地址只放行精确 origin 白名单；
配置键随之迁到 `app.onlineOpenApi.*`（见该包 README）。组态侧只保留 `ScadaHttp*` 的 `typealias` 别名。

`ScadaHostConfigSpi` 只负责变量运行态与 Node 路径（`app.scada.*`）；在线调用策略在
`OnlineOpenApiConfigSpi`（`app.onlineOpenApi.*`，本站地址取 `app.publicBaseUrl` / `PUBLIC_BASE_URL`）。
两者的优先级都是「环境变量 → YAML → 模块默认值」。

```yaml
app:
  scada:
    variableRuntime:
      enabled: true
    node:
      executable: node          # 变量计算的 Node 可执行文件；桌面由打包运行时注入绝对路径
```

| 配置键 | 环境变量 | 默认值 |
| --- | --- | --- |
| `app.scada.variableRuntime.enabled` | `SCADA_VARIABLE_RUNTIME_ENABLED` | `true`（数据库未启用时强制关闭） |
| `app.scada.node.executable` | `SCADA_NODE_EXECUTABLE` | `node`（取 `PATH`，桌面注入绝对路径） |

在线调用的配置见 `studio/lib/common/online-openapi/README.md`：
`app.onlineOpenApi.allowedOrigins`（`ONLINE_OPENAPI_ALLOWED_ORIGINS`）、
`app.onlineOpenApi.timeoutMillis`（`ONLINE_OPENAPI_TIMEOUT_MILLIS`）。

宿主在 `module.yaml` 依赖 `//studio/lib/biz/iot/impl-iot-scada-ktor` 即完成装配，不需要自己的 `scada` 包。
`NodeScadaEvaluator` 的 Node 路径由 `app.scada.node.executable`（`SCADA_NODE_EXECUTABLE`）提供，`lib/biz/scada` 自己不读宿主配置。

验证：

```shell
./kotlin build -m impl-iot-scada-ktor
./kotlin test -m impl-iot-scada-ktor
```
