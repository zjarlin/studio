# 天津高压釜装配与采集验收

这是宿主示例，不向通用协议库注入天津业务。使用现有聚合 HTTP API、PLC4X 和设备模拟库，连接只指向本机回环地址。

## 点表来源与模型

`source-points.json` 取自天津项目开发库的 16 米高压釜产品（源产品 ID `2088083993885904896`）有效地址配置；三色灯定义同时核对天津项目迁移 `V20260912_120000__configure_production_light_commands_and_feedback.sql`。不包含源设备网络地址或凭据，不代表所有型号的现场点表相同。

- 本体模型：急停、主接触器、加热、保温、风机等 S7 信号。
- 灯组件：`light.main`，控制写 M0.0/M0.1/M0.3/M0.4，三色灯反馈读 Q0.5/Q0.6/Q0.7，机箱反馈读 Q0.1/Q0.2/Q0.3。
- 电表模型：21 个属性，三次装配为 `meter.branch1`、`meter.branch2`、`meter.branch3`。原寄存器零起始偏移分别从 378、420、504 开始，映射到 PLC4X 的一开始地址时加 1，使用大端 REAL（两个寄存器）。
- 原无协议地址的汇总占位属性不伪造采集值；完整配置有 85 个绑定，其中 82 个可读。

三色灯和机箱灯共用 PLC 连接。三路电表复用同一 Modbus TCP 网关连接；电表型号语义由组件表达，不为每个组件复制产品。

## 运行

在 iot-app 根目录，按 `studio/lib/iot/device-simulator/AGENTS.md` 启动 JVM 后端（无需 Python SDK；虚拟串口测试需 socat）。以下脚本只依赖 Python 标准库：

```sh
export IOT_API_URL=http://127.0.0.1:48159/admin-api
export IOT_ADMIN_USER=管理员账号
export IOT_ADMIN_PASSWORD=管理员密码
python3 examples/tianjin-assembly/configure.py
python3 examples/tianjin-assembly/acceptance.py
```

配置脚本按唯一业务键查找并复用两个产品与两个模拟设备，模型内容相同则复用已发布版本。重新配置会覆盖这组明确命名的示例装配；不会改变原天津设备的连接。状态写入 `/tmp/iot-tianjin-scenario.json`（可用 `IOT_SCENARIO_STATE` 覆盖），不保存登录令牌。

高压釜产品的 S7 模拟器监听 19102，电表产品的 Modbus 模拟器监听 19502。两台示例设备通过实际采集调度器读取并持久化；它们的名称包含“模拟”，不会把这些样本写到原天津设备上。端口占用会明确失败。重启后端后可在独立模拟器菜单启动，或重新运行配置脚本恢复；关闭页面不会停止模拟器。

## 验收边界

`acceptance.py` 检查：82 个属性入库、三路实例隔离、组合命令与反馈分离、操作幂等、配置修订拒绝、条件事件、历史分页、断线坏质量、独立连接继续工作和自动重连。历史分页固定截止时间，避免持续采集导致页窗口移动。

程序写 M 区不会自动假造 Q 区反馈。验收通过模拟值接口明确改变 Q 区，随后必须由真实协议读取。模拟器不是完整 PLC 程序仿真。

页面入口为设备/产品详情的生成子页。采集历史由元数据 `REST_PAGE` 生成；模型、连接、行为、实时控制与模拟通过宿主注册面板接入，不手改生成文件。

## 独立模拟器菜单

模拟服务器现在由「设备管理 → 设备模拟器」统一管理。`configure.py` 创建/复用「天津高压釜与灯控 PLC」「天津三路电表」「三色灯 S7 演示」，分别监听 19102、19502、19103。三色灯模板可编辑 M0.0、Q0.1/Q0.2/Q0.3、I0.0 的地址、含义和权限。点位初始值持久化，运行值可由服务端更新或真实协议客户端写入。

独立模拟器不因关闭产品/设备详情而停止。演示设备使用其连接地址走正常采集与 PG 历史；产品/设备页的模拟器子页用于关联、打开共享编辑器，以及显式使用模拟地址。重新运行示例会保留已保存的模拟器配置，不覆盖用户修改。旧 `/assembly/simulation/*` 接口已移除，脚本使用 `/iot/simulator/runtime/*`。

## 全协议采集 E2E

`protocol_acceptance.py` 从运行时协议目录选择全部已安装模拟器，覆盖 S7、Modbus TCP、Modbus RTU/ASCII over TCP、OPC UA。每种协议都经过创建服务器、发布模型、配置产品、应用到设备、启用定时采集的完整流程。断言包含原始值和工程值换算、服务端改值、设备客户端写入与幂等、只读保护、断线坏质量、同端口重连、PostgreSQL 历史和固定截止时间分页。测试不调用手动采集来填充遥测。

共址权限回归可通过 `python3 -m unittest discover -s examples/tianjin-assembly -p 'test_*.py'` 离线运行。M0.3/M0.4 同时承载只读反馈和可写命令，模拟器按地址合并写权限；物模型的反馈属性仍为只读。

在单独的本机测试宿主及克隆 PostgreSQL 上运行，先停用克隆库从原库复制的采集任务。账号和密码仍由上面的环境变量传入：

```sh
export IOT_API_URL=http://127.0.0.1:48161/admin-api
python3 examples/tianjin-assembly/protocol_acceptance.py
```

可加 `--protocol opcua` 单独定位协议，或 `--report /tmp/自定义报告.json` 指定报告路径。默认报告为 `/tmp/iot-protocol-collection-e2e.json`，无令牌和密码。每次运行创建的临时资产最终停止并调用删除 API；逻辑删除和历史审计数据只留在隔离测试库，测试环境可整体销毁。任一断言或清理失败均以非零退出。

天津组合场景可在同一克隆宿主另行验证；使用独立状态文件和端口偏移，不打断原演示服务器：

```sh
export IOT_SCENARIO_STATE=/tmp/iot-tianjin-e2e-clone.json
export IOT_SIMULATOR_PORT_OFFSET=2000
python3 examples/tianjin-assembly/configure.py
python3 examples/tianjin-assembly/acceptance.py
```

偏移只初始化新建模拟器；已有模拟器的配置仍以工作台保存值为准。`acceptance.py` 使用独立模拟器 API，退出时恢复执行前的模拟值。

协议与串口完整验收见 [串口及九组合验收](../../docs/iot-refactor/serial-simulator-acceptance.md)。协议名称统一后，示例按说明首段匹配用途；连接直接引用模拟器的返回端点。新实例默认仅本机监听；共享数据库采用远端采集时显式设置 `IOT_SIMULATOR_HOST` 为模拟器主机地址。串口模拟和串口采集必须运行在同一主机。
