# 独立设备模拟器

由 Studio 的 iotSimulator 模型生成列表、菜单、资料表单和工作台。这里注册 iot.simulator.server 自定义面板，负责协议服务器配置、实时值和真实客户端操作，不手改 generated 目录。

协议与模板来自 /iot/simulator/runtime/protocols。配置持久化，运行值单独修改，不自动覆盖初始值；切换页面不会停止服务。运行时每两秒读取真实服务端内存，组件卸载清理定时器。修改配置前必须停止服务器。客户端写入 UNKNOWN 需要回读确认，禁止自动重试。

S7 支持 M/I/Q/DB 地址；Modbus 各协议使用相同寄存器语义，RTU/ASCII 为 TCP 帧传输。OPC UA 支持显式类型、权限、方法和事件。messages.ts 提供界面本地化。通用值编辑复用装配工作台的 ValueEditor。

串口参数放在 SerialConfiguration.vue；传输选项来自模拟服务 SPI，驱动名称由后端与真实采集能力目录求交。RTU/ASCII 串口模式不展示 TCP 监听地址和端口。名称由后端派生，配置保存后通知生成的详情刷新。
