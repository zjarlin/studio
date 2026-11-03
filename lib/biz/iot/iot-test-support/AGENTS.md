# iot-test-support 使用指南

跨功能测试使用的 Controller stub、装配设备模拟客户端和租户上下文。只允许 test-dependency 消费，不得由宿主或生产模块的 dependencies 引入。`runtimeModelContract` 读取 iot-contracts 的运行时契约资源，`AssemblyTestServices` 使用独立数据源；数据库生命周期由测试负责。

## 使用与运行

真实依赖入口见 module.yaml。宿主配置是唯一默认值来源，禁止在此增加应用入口或保存数据库凭据。生产生命周期与错误处理由现有宿主负责，测试异常必须直接报告。

测试消费方声明 `../iot-test-support` 为 test-dependency；测试支撑入口在 src/main/kotlin，测试入口在各功能的 src/test/kotlin。

## 验证

在 iot-platform 根执行 `./studio/kotlin build -m iot-test-support` 与 `./studio/kotlin test -m iot-tests`；具体功能另执行 `./studio/kotlin test -m iot-<feature>`。Studio 独立构建将命令改为 `./kotlin`。此路径为仓库模块，尚未发布 Maven 制品。

