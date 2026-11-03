# iot-test-support

跨功能测试使用的 Controller stub、装配设备模拟客户端和租户上下文。只允许 test-dependency 消费，不得由宿主或生产模块的 dependencies 引入。`runtimeModelContract` 读取 iot-contracts 的运行时契约资源，`AssemblyTestServices` 使用独立数据源；数据库生命周期由测试负责。

维护指南见 [AGENTS.md](AGENTS.md)。模块尚未独立发布，仓库路径为 `lib/biz/iot/iot-test-support`。

