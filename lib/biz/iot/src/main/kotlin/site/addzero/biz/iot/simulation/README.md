# 设备模拟器

## 独立模拟设备

新的入口是 Studio `iotSimulator` 模型：生成列表、CRUD 与详情工作台，`SimulatorService` 承担协议进程和真实客户端操作。协议能力直接来自 `DeviceSimulator.protocols()`，不建协议字典。运行中禁止修改协议配置或删除；关闭页面不中断进程，应用关闭统一释放。运行记录与配置快照进入 `iot_simulator_*`，不写设备遥测。

`SimulatorLinks` 仅维护产品/设备的可选关联；模拟器先独立存在。设备要走正常采集入库，需显式把模拟器地址保存到设备的连接配置并启用采集。租户由生成实体及当前 CallContext 决定，禁止通过传入 owner 绕过模拟器权限。配置保存使用 expectedRevision 乐观锁；启动再次校验版本，跨进程由数据库 RUNNING 唯一约束保护。

配置与生命周期验证：从仓库根运行 `IOT_TEST_JDBC_URL=... IOT_TEST_DB_USER=... ./kotlin test -m iot`。`SimulatorStoreIntegrationTest` 使用独立 schema 检查租户、乐观锁、活动进程约束及数字日志。

模拟器名称在配置保存事务及资产 CRUD mutation 中由协议名称派生，格式为“协议名 模拟器”。说明保留业务用途。Studio 元数据隐藏手动名称输入，禁止直接改生成页面。串口虚拟端点按模拟器 ID 稳定分配；配置保存和客户端目录仍不访问真实设备。
