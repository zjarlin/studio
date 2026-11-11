# IoT SCADA Ktor Starter

把组态（SCADA）运行态接到 IoT 宿主的三个适配器，宿主只做装配，不写业务或网络策略代码：

- `IotScadaDeviceGateway`：`DEVICE_READ` / `DEVICE_WRITE` 节点接到设备装配页已保存的连接、点位与换算。
- `IotScadaHttpActionGateway`：`HTTP_REQUEST` 动作的网络策略；本站 origin（`app.publicBaseUrl`）始终放行并注入调用者令牌，其它地址只放行精确 origin 白名单。
- `ScadaVariableStarter`：把 `ScadaVariableRuntime` 绑定到 Ktor 生命周期，关闭数据库时不启动。

接口资产调用本站接口时，网关注入当前调用者的访问令牌；令牌只在 origin 等于 `app.publicBaseUrl` 时下发，
因此资产定义里不保存 `Authorization`，第三方地址也拿不到它。

`ScadaHostConfigSpi` 是唯一的配置入口，值来自应用 YAML 的 `app.scada.*`（本站地址取 `app.publicBaseUrl` / `PUBLIC_BASE_URL`），部署差异可用同名环境变量覆盖
（优先级：环境变量 → YAML → 模块默认值）。

```yaml
app:
  scada:
    variableRuntime:
      enabled: true
    node:
      executable: node          # 变量计算的 Node 可执行文件；桌面由打包运行时注入绝对路径
    httpAction:
      allowedOrigins: ""          # 本站以外的精确 HTTP(S) origin，逗号分隔；留空表示只允许本站
      timeoutMillis: 10000
```

| 配置键 | 环境变量 | 默认值 |
| --- | --- | --- |
| `app.scada.variableRuntime.enabled` | `SCADA_VARIABLE_RUNTIME_ENABLED` | `true`（数据库未启用时强制关闭） |
| `app.scada.node.executable` | `SCADA_NODE_EXECUTABLE` | `node`（取 `PATH`，桌面注入绝对路径） |
| `app.scada.httpAction.allowedOrigins` | `SCADA_HTTP_ACTION_ALLOWED_ORIGINS` | 空 = 只允许本站（`app.publicBaseUrl`） |
| `app.scada.httpAction.timeoutMillis` | `SCADA_HTTP_ACTION_TIMEOUT_MILLIS` | `10000` |

宿主在 `module.yaml` 依赖 `//studio/lib/biz/iot/impl-iot-scada-ktor` 即完成装配，不需要自己的 `scada` 包。
`NodeScadaEvaluator` 的 Node 路径由 `app.scada.node.executable`（`SCADA_NODE_EXECUTABLE`）提供，`lib/biz/scada` 自己不读宿主配置。

验证：

```shell
./kotlin build -m impl-iot-scada-ktor
./kotlin test -m impl-iot-scada-ktor
```
