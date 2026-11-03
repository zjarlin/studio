# iot-driver-binding 使用指南

## 职责和入口

本模块只负责 driver，实现位于 `src/main/kotlin/site/addzero/biz/iot/driver`。包内 README 与 Controller/Service 是真实 API 入口。宿主在 module.yaml 声明 `//studio/lib/biz/iot/iot-driver-binding` 即可消费；沿用宿主的 Koin 和 Controller 注册机制，不另建 JVM 入口。

## 依赖与配置

实体、DTO、Service 接口来自 `../iot-contracts`；功能依赖见本模块 module.yaml。协议能力复用相邻 device-runtime、protocol-reader，禁止反向依赖父聚合模块。生成脚手架归属由 iot-contracts/source-layout.properties 管理，修改元数据后在宿主根执行 `./studio/kotlin do codeStudioSync -m iot-contracts`。

数据库、租户上下文和调度生命周期由宿主提供，默认配置仍在 backend 的 YAML。异常沿用领域和传输层处理；UNKNOWN 设备执行结果不得自动重试。数据库测试只能使用隔离测试库。

## 验证

在 iot-platform 根目录执行 `./studio/kotlin test -m iot-driver-binding`；独立 Studio 仓库使用 `./kotlin test -m iot-driver-binding`。跨域集成验证另执行 `./studio/kotlin test -m iot-tests`。测试辅助库 iot-test-support 只作 test-dependency。
