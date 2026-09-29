# MQTT 模拟器与消息采集验收

> 历史验收记录：模拟器已迁移到 JVM，当前部署和复现方式见 [JVM 模拟器验收](jvm-simulator-acceptance.md)。本文中的 Python SDK 部署步骤已失效。

2026-09-16 完成。菜单「设备管理 → 设备模拟器」现可选择 MQTT 3.1.1，并已保存、启动「MQTT 温度与三色灯演示」。产品/设备的「连接与点位」动态目录也包含 MQTT。

## 实现及使用

- 通用客户端独立库：`studio/lib/iot/protocol-mqtt`，入口和完整 Agent 指南见其 AGENTS.md。复用 Eclipse Paho 1.2.5，接入统一 DeviceClient；MQTT 不冒充 PLC4X 驱动。
- 模拟器复用 aMQTT 0.12.0 + aiomqtt 2.5.1，包含真实 Broker 和虚拟设备；统一设备模拟 API。
- 遥测地址示例 `device/state#/temperature`，指令地址 `device/command#/temperature`。支持字段名称/含义、JSON Pointer、数据类型、初值、只读、发布周期、QoS 0/1/2 和保留消息。
- 演示端点：`mqtt:tcp://127.0.0.1:19183?qos=1&max-age-ms=10000`。默认周期 1000ms；周期 0 为仅改值时发布。
- MQTT 原生消息订阅进入设备采集和 PostgreSQL 历史，沿用物模型类型校验和倍率换算。目录由运行时客户端提供；没有新增协议字典表，也没有手改生成页面。
- 指令审计区分 PUBLISHED 与 SUCCEEDED。Broker 确认只是已发布；设备同属性 WAIT 反馈确认后才可视为执行成功。未知写入不重试。
- Broker 在线不代表设备数据新鲜。未到达/无时间的保留消息/过期/字段错误/断线分别保留 NO_DATA、RETAINED、STALE、INVALID_VALUE、CONNECTION_ERROR，坏质量不会补零。

## 验证证据

最终 223 个后端测试通过且无跳过：protocol-mqtt 2、protocol-reader 4、device-runtime 7、device-simulator 35、iot 175。日志 `/tmp/iot-mqtt-contract-tests.log`、`/tmp/iot-mqtt-full-tests.log`。可执行 JAR 打包通过。

真实 Broker 测试覆盖多客户端同时连接、字段映射、服务端改值、指令反馈、只读与非法指令不执行、保留消息、过期、30 条突发消息、断线和重订阅。

API 端到端验收在原库备份恢复的隔离测试库进行：六种协议均通过产品模板 → 设备应用 → 独立模拟器 → 自动采集 → PostgreSQL 最新值与历史查询 → 写回 → 断线与恢复。可复跑脚本 `examples/tianjin-assembly/protocol_acceptance.py`，结果见 [mqtt-protocol-e2e.json](mqtt-protocol-e2e.json)。

| 协议 | 点位 | 历史记录 |
| --- | ---: | ---: |
| MQTT | 5 | 160 |
| Modbus TCP | 4 | 20 |
| Modbus RTU over TCP | 4 | 20 |
| Modbus ASCII over TCP | 4 | 20 |
| S7 | 7 | 35 |
| OPC UA | 4 | 20 |

独立 SQL 核对 MQTT：140 条 OK、10 条 RETAINED、5 条 STALE、5 条 CONNECTION_ERROR；非 OK 值全部为空。1000 至 1019 的 20 条突发温度消息逐条存在，没有被定时缓存采集覆盖。所有临时测试设备、产品、模拟器均清理；审计历史仅留在隔离库。测试 API 已停止。

浏览器真实操作已通过：独立菜单进入、选择 MQTT、模板配置读写主题和参数、保存并重载、启动、读取 5 个 OK 点位、红灯指令发布及遥测变 ON、服务端恢复 OFF 并回读。无 pageerror。运行日志 `/tmp/iot-mqtt-browser.log`，截图 `/tmp/iot-mqtt-browser-config.png`、`/tmp/iot-mqtt-browser-verified.png`。

前端生产构建和改动目录 ESLint 通过。全量 vue-tsc 仍有 1365 个基线错误，改动的 simulator/assembly 目录无错误，不能宣称全项目类型检查通过。

本地 48159 已运行新 JAR，原数据库连接不变。原有 3 套模拟器及实时值恢复；既有天津设备的 82/63 个点位全部为 OK；产品 5、设备 23 未增减。新增的 MQTT 演示仅是独立模拟器，未自动绑定业务设备或往原库写入测试遥测。

## 范围

当前适配 MQTT 3.1.1 + JSON；客户端支持 TCP/TLS 和用户名密码，真实联调证明覆盖本地匿名 TCP。MQTT 5、WebSocket、厂商二进制解析、生产 Broker TLS/认证未纳入本次验收。模拟 Broker 是本地联调配置。

消息队列有界，溢出中断并报告异常；QoS 与 PostgreSQL 事务不是一体，不承诺断电零丢失或数据库 exactly-once。sourceTimeMillis 是接收时刻，不能当设备原始采样时间。当前不接受通配符点位，设备需绑定具体主题。

PLC4X 驱动目录：https://github.com/apache/plc4x/tree/develop/plc4j/drivers

Paho 官方说明：https://eclipse.dev/paho/clients/java/
