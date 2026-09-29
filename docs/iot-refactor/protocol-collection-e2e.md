# 全协议模拟与采集 E2E

> 历史验收记录：模拟器已迁移到 JVM，当前部署和复现方式见 [JVM 模拟器验收](jvm-simulator-acceptance.md)。本文中的 Python SDK 部署步骤已失效。

验收日期：2026-09-16。上轮五种协议的模拟读写已验证，但定时采集入库只覆盖天津 S7 与 Modbus TCP；本轮补齐五种协议的完整 API 级 E2E。

## 实际结果

| 协议 | 真实驱动 | 点数 | 本轮历史记录 | 断线空值记录 | 结果 |
| --- | --- | ---: | ---: | ---: | --- |
| Modbus TCP | plc4x:modbus-tcp | 4 | 20 | 4 | 通过 |
| Modbus RTU over TCP | plc4x:modbus-rtu | 4 | 20 | 4 | 通过 |
| Modbus ASCII over TCP | plc4x:modbus-ascii | 4 | 20 | 4 | 通过 |
| S7 | plc4x:s7 | 7 | 35 | 7 | 通过 |
| OPC UA | plc4x:opcua | 4 | 20 | 4 | 通过 |

每种协议均由 HTTP 创建模拟器、发布物模型、配置产品、应用到设备并启用正常采集调度。测试通过真实 TCP 协议通信，没有使用手动 read 结果填充遥测。先查询设备最新值和历史接口，再独立核对 PostgreSQL，五种协议共保存 115 条本轮样本。

每种协议覆盖：初始值与类型、原始值与倍率/偏移换算、服务端改值、设备客户端写回、幂等命令、只读拒写、断线坏质量与空值、同端口重连、固定截止时间的历史分页。S7 同时覆盖 M/I/Q 位点及 DB 的有符号整数和浮点数；OPC UA 包含布尔、浮点、无符号整数、字符串节点。

天津完整场景另外通过：82 个采集点、三个电表实例、组合动作、M/Q 指令反馈分离、事件边沿、幂等、陈旧修订拒绝、历史分页、Modbus 断线时 S7 继续采集及自动恢复。

## 补测发现并修复

1. S7 非零位偏移读取错误：Snap7 会在资源回调后按原偏移提取位，适配器必须返回内存字节，不能提前右移成 0/1。新增 M/I/Q/DB 初值和写后回读回归，先复现失败，再修复通过。依据：[Snap7 ReadArea 实现](https://github.com/SCADACS/snap7/blob/master/src/core/s7_server.cpp)。
2. S7 断线后复用失效会话：在 SDK 操作前检查连接状态，断开时抛出连接异常，让共享连接管理器失效旧会话，由下一次采集重新连接；不自动重放写入。新增五协议同端口重启回归。
3. 天津 M0.3/M0.4 共址权限：反馈先出现时会把同址命令配置成只读。现在服务端按地址合并写权限，业务模型反馈仍保持只读；补充离线点表回归。

本轮协议读取库 4 项、模拟器库 30 项、点表回归 1 项全部通过，外部协议测试无跳过。后端重新打包成功，修复已更新到本地 48159 服务。

## 环境与恢复

全协议及天津断线验收运行在隔离克隆库 `127.0.0.1:55447/iot_simulator_20260916` 和本机 48161 测试宿主。临时产品、设备、模拟器在 finally 中停止并调用删除 API；测试历史只留在克隆库供审计。

验收完成后已停止测试宿主及其模拟服务器，原库服务继续运行。

正式本地服务继续连接原 `192.168.31.133:5432/iot-app`，没有新增 E2E 资产。更新前保存三套演示配置和运行值，更新后恢复，针对天津示例仅修正 M0.3/M0.4 两个服务端写权限。三套模拟器的真实协议回读均与保存的运行值一致；原库高压釜 82 点、电表 63 点质量全部 OK。

RTU/ASCII 本次使用 TCP 承载相应帧，未覆盖实体串口。此报告证明后端、真实协议和 PostgreSQL 链路，不把 API E2E 表述为五协议浏览器逐项操作验收。

## 重复执行

仓库入口见 [示例 README](../../examples/tianjin-assembly/README.md) 与 [Agent 指南](../../examples/tianjin-assembly/AGENTS.md)。账号密码仅从环境变量读取。

```sh
IOT_API_URL=http://127.0.0.1:48161/admin-api \
  python3 examples/tianjin-assembly/protocol_acceptance.py
python3 -m unittest discover -s examples/tianjin-assembly -p 'test_*.py'
IOT_SIMULATOR_PYTHON="$PWD/studio/lib/iot/device-simulator/build/runtime/bin/python" \
  ./kotlin test -m protocol-reader -m device-simulator
```

本轮原始结果：`/tmp/iot-protocol-collection-e2e.json`、`/tmp/iot-protocol-collection-e2e-delivery.log`、`/tmp/iot-protocol-e2e-persistence.log`、`/tmp/iot-tianjin-e2e-acceptance-delivery.log`、`/tmp/iot-protocol-recovery-tests.log`。

后续 MQTT 及六协议验收见 [MQTT 模拟器与消息采集验收](mqtt-simulator-acceptance.md)。

后续真实串口及 9 个协议/传输/客户端组合验收见 [串口与全协议采集](serial-simulator-acceptance.md)。此处早期 TCP 帧传输报告保留为历史记录。
