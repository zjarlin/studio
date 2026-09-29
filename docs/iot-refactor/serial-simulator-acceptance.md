# 串口模拟与全协议采集验收

> 历史验收记录：模拟器已迁移到 JVM，当前部署和复现方式见 [JVM 模拟器验收](jvm-simulator-acceptance.md)。本文中的 Python SDK 部署步骤已失效。

验收日期：2026-09-16。当前安装的 6 种模拟协议、9 个协议/传输/客户端组合全部通过。原始结果与独立 PostgreSQL 计数见 [serial-protocol-e2e.json](serial-protocol-e2e.json)。

| 协议 | 传输 | 真实客户端 | 点数 | PG 样本 | 坏质量空值 |
| --- | --- | --- | ---: | ---: | ---: |
| modbus-ascii | serial | plc4x:modbus-ascii | 4 | 28 | 4 |
| modbus-ascii | tcp | plc4x:modbus-ascii | 4 | 20 | 4 |
| modbus-rtu | serial | plc4x:modbus-rtu | 4 | 28 | 4 |
| modbus-rtu | tcp | plc4x:modbus-rtu | 4 | 20 | 4 |
| modbus-tcp | tcp | plc4x:modbus-tcp | 4 | 20 | 4 |
| mqtt | tcp | mqtt | 5 | 160 | 20 |
| opcua | tcp | opcua | 4 | 20 | 4 |
| opcua | tcp | plc4x:opcua | 4 | 20 | 4 |
| s7 | cotp | plc4x:s7 | 7 | 35 | 7 |

独立查询 PostgreSQL 共确认 351 条样本，其中 296 条 OK、55 条坏质量空值。HTTP 验收依次创建物模型、产品、设备和模拟器，启用正常采集调度，验证服务端改值、设备端写入与回读、倍率/偏移、只读拒写、请求幂等、停止后坏质量、同地址恢复和历史分页。MQTT 另外覆盖无源时间保留消息、STALE、20 条突发消息逐条落库。没有用手动读取填充遥测。

先运行完整矩阵，修复原生 OPC UA 的无符号写入类型后重新执行两个 OPC UA 驱动以及 S7，报告汇总各组合的成功运行。

## 本次改动

- RTU/ASCII 默认串口，可配置波特率、数据位、校验位、停止位和从站号；TCP 帧传输是独立选项。PyModbus + pySerial 服务端、socat PTY 对与 PLC4X serial 客户端完成真实通信。没有自行实现串口转发、Modbus 帧或校验和。
- 模拟目录由 SimulationProvider ServiceLoader 发现；采集客户端来自 PLC4X ServiceLoader 与原生 MQTT/OPC UA 适配器。页面显示两类实现来源，模拟服务不能由客户端驱动是否存在来冒充。目录不入库。
- 串口总线按真实端口互斥，每次 SDK 操作结束后释放端口，修复后台采集占有串口时控制端无法写入的问题。失败写入仍不自动重放。
- Milo 原生写入保留 UInt16/UInt32/UInt64 及数组元素类型，SDK 检查范围；修复真实入库 E2E 发现的 Bad_TypeMismatch。
- 名称统一为“协议名 模拟器”，用途保存在说明。Studio 元数据移除名称输入，后端派生名称。修改生成器刷新只读摘要及列表，同时保留基本资料草稿；没有直接修改生成页面。

## 验证与运行

- 模拟器 42 项、协议读取 4 项、OPC UA 转换 5 项、IoT 后端 175 项、前端生成器 32 项、示例 2 项测试通过，相关协议测试无跳过。
- 前端生产构建与改动工作台 ESLint 通过。一次全量 vue-tsc 仍报告原有 1365 项错误，涉及历史页面与组件；本次检查的模拟器、装配面板与模拟器生成目录无错误，不能称全仓类型检查通过。
- 浏览器在克隆库上验证从无名称创建、RTU 参数修改、保存、自动命名、只读摘要刷新、保留未保存草稿、真实读写及删除临时实例。原库页面再次验证串口配置与真实读取 4 点 OK，并恢复停止状态。
- 原库仍为原数据源，产品 5、设备 23、模拟器 5。四套原运行模拟器恢复原值；用户创建的 RTU 草稿已配置电表模板，并保持停止。业务用途保存在说明中。
- 部署后发现共享库采集主锁由 192.168.31.252 上的实例持有。仅把两套天津演示模拟器和对应产品/设备连接改成当前主机 192.168.31.75 的实际监听地址；没有终止外部采集进程。高压釜 82 点及电表设备 63 点持续采集恢复为 OK。其他原资产没有改动。
- 临时资产通过公开 API 清理，采集已停止，测试历史只留在克隆库。

## 边界与复现

串口验收使用虚拟 PTY，未接真实 RS-485 硬件，不能证明电气参数、线缆、波特率不匹配或硬件流控的表现。串口模拟与采集必须同机；共享库中由另一台主机执行采集时，不能直接使用本机 PTY 路径。物理模式要求分别配置线缆两端的服务端和客户端串口。

目录中的模拟传输才属于本次矩阵：不宣称验证 PLC4X 全部生态驱动或 TLS、UDP、认证等未安装模拟服务的变体。MQTT 客户端为 Eclipse Paho，不是虚构的 PLC4X MQTT 驱动。

```sh
IOT_SIMULATOR_PYTHON="$PWD/studio/lib/iot/device-simulator/build/runtime/bin/python" ./kotlin test -m protocol-reader -m device-simulator
IOT_API_URL=http://127.0.0.1:48161/admin-api python3 examples/tianjin-assembly/protocol_acceptance.py
```

账号密码从 IOT_ADMIN_USER / IOT_ADMIN_PASSWORD 环境变量读取。运行前按照 lib 的 AGENTS.md 安装 Python SDK、pySerial 和 socat；使用隔离测试库。可用 --protocol 与 --transport 筛选，默认从运行时目录枚举整个支持矩阵。
