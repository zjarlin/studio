# 天津示例维护指南

本目录是宿主配置和验收边界，不能成为通用库依赖。运行方式和点表来源见 [README](README.md)。

- 模型、装配与控制调用 `/iot/{product|device}/assembly`，模拟服务器调用 `/iot/simulator/runtime`；禁止直写运行表或绕过模拟器公共生命周期接口。
- 驱动标识从 `/capabilities` 按协议码选择，不将协议码当作 driverId。
- `configure.py` 只更新 `TJ-AUTOCLAVE-16`、`TJ-POWER-GATEWAY`、`TJ-SIM-CORE`、`TJ-SIM-GATEWAY`。修改已有现场资产需另做来源核对。
- 采集端点只使用本示例模拟器返回的地址；默认 `127.0.0.1`。共享数据库的采集实例在另一台主机时，可显式用 `IOT_SIMULATOR_HOST` 配置模拟器所在主机的局域网地址，不得复制源设备 IP 来跑验收。修改寄存器需保留零起始到 PLC4X 一开始地址的转换及 REAL 宽度。
- 不能把命令结果当作反馈；M 与 Q 地址各自验证。初始化场景后运行 acceptance.py，失败必须保留异常，断线测试必须在 finally 恢复服务器。
- `source-points.json` 只保存点表必要字段，不存账号、密码、真实网络地址和原始业务历史。新增测试应防止重复制造产品、模型版本和垃圾样本。
- `protocol_acceptance.py` 在本机隔离测试宿主执行，从运行时目录枚举全部模拟协议。通过公开 API 创建临时产品、设备、模拟器，启用正常调度后核对 latest/history-page；禁止使用手动 read 的返回结果代替入库验收。结束时停止并删除本轮临时资产，发布模型按内容复用，历史保留在测试库供审计。
- 克隆宿主应使用独立数据库、端口与 `IOT_SCENARIO_STATE`。天津示例支持 `IOT_SIMULATOR_PORT_OFFSET` 避免占用正在运行的演示端口；不要对原现场资产运行断线验收。`acceptance.py` 最终会恢复执行前的模拟值和服务状态。

名称由协议派生；示例用途保存在说明首段，重复初始化按用途查找，不按协议名称制造重复实例。已保存配置不覆盖，设备连接必须引用 start 返回的 connectionString。串口 PTY 只能由同主机采集实例打开，TCP 演示可使用局域网端点。
