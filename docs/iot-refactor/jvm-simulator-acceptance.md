# JVM 模拟器迁移验收

验收日期：2026-09-16。本次替换协议服务器运行环境，继续使用原设备模型、模拟器配置、统一 SPI、客户端和采集链路。

## 运行依赖

- Modbus：j2mod 3.4.0；TCP、RTU/ASCII 串口及 TCP 帧传输。
- MQTT：Moquette 0.18.0 + Eclipse Paho 1.2.5。上游 0.17 的 QoS 1 保留标志问题在真实测试中暴露，最终使用 0.18.0。
- OPC UA：Eclipse Milo 1.1.7；匿名 None 端点发布 SDK 生成的应用证书，并返回明确 endpoint-host，同时支持 Milo 与 PLC4X 客户端。
- S7：Snap7 1.4.2 + JNA 5.17.0，四个平台资源随 JAR 打包。当前实际验收平台为 macOS arm64，其他平台仅打包。
- 应用无需 Python、pip、venv 或 Python 协议 SDK。旧 ProcessSimulator、JSONL worker、Python 资源及安装脚本已删除。示例 Python 验收脚本只是开发工具。
- 虚拟串口 PTY 仍需要 socat；物理串口用 jSerialComm，不依赖 socat。PTY 不能证明 RS-485 电气与线缆行为。

## 验证范围

42 项原有模拟器真实协议测试通过、0 跳过；新增 PLC4X→Milo 读写回归及 5 项原生方法/事件/订阅检查在最后修改后共 6 项通过。协议客户端 9 项、IoT 后端 175 项通过。未重复无关前端构建，此次前端消费运行时目录，无生成代码改动。

最终可执行 JAR 在隔离数据库 `iot_simulator_20260916` 上通过以下 9 条 API→真实协议→正常采集调度→PostgreSQL 路径，完整结果见 [JSON 报告](jvm-protocol-e2e.json)。

| 协议 | 传输 | 客户端 | 点数 | 结果 |
| --- | --- | --- | --- | --- |
| modbus-ascii | serial | plc4x:modbus-ascii | 4 | 通过 |
| modbus-ascii | tcp | plc4x:modbus-ascii | 4 | 通过 |
| modbus-rtu | serial | plc4x:modbus-rtu | 4 | 通过 |
| modbus-rtu | tcp | plc4x:modbus-rtu | 4 | 通过 |
| modbus-tcp | tcp | plc4x:modbus-tcp | 4 | 通过 |
| mqtt | tcp | mqtt | 5 | 通过 |
| opcua | tcp | opcua | 4 | 通过 |
| opcua | tcp | plc4x:opcua | 4 | 通过 |
| s7 | cotp | plc4x:s7 | 7 | 通过 |

实际查询 iot_aggregate_telemetry：356 条样本，296 条 OK、60 条坏质量；坏质量记录的 value/raw_value 均为空，不伪造零值。覆盖配置保存、初值、缩放、服务端改值、客户端读写及幂等、只读拒写、断线、同地址重启、历史分页。MQTT 额外覆盖保留/过期与 20 条突发消息逐条入库。测试资产清理后，隔离库启用采集数为 0，测试宿主已停止。

## 原库部署与页面

本地 48159 服务已替换最终 JAR（PID 66965），数据源仍为 `192.168.31.133:5432/iot-app`，产品 5、设备 23、模拟器 5。部署前保存并逐项验证模拟器配置修订与内容；四套运行实例恢复原端点与当前值；RTU 实例保持停止。恢复后应用没有 Python 子进程。

共享库采集主实例继续工作，未改动外部进程。18:07:19 实际 PostgreSQL 最新值：高压釜 82/82 OK、电表 63/63 OK。

使用真实前端 5179 的自动化浏览器验证：Modbus RTU 页面展示 j2mod、串口参数，启动后客户端真实读取 4 点 OK，测试后恢复停止；页面无 JavaScript 错误。截图位于本机 `/tmp/iot-jvm-original-config.png`、`/tmp/iot-jvm-original-list.png`。

## 复现

在宿主根目录：

```sh
./kotlin test -m device-simulator -m protocol-reader -m protocol-opcua
./kotlin package -m iot-app -f executable-jar
IOT_API_URL=http://127.0.0.1:48161/admin-api python3 examples/tianjin-assembly/protocol_acceptance.py
```

API 验收账号由 IOT_ADMIN_USER / IOT_ADMIN_PASSWORD 环境变量提供。必须使用隔离测试库；不要把克隆库端点覆盖到原业务设备。

库消费、生命周期、SPI 扩展、平台限制和测试说明已同步 [AGENTS.md](../../studio/lib/iot/device-simulator/AGENTS.md)。
