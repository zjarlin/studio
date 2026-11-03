# iot-tests 使用指南

跨功能路由、生成元数据与历史迁移回归。功能自身单元测试留在各功能模块；本模块不发布业务 API，不进入宿主依赖。文件型迁移断言读取相邻 iot-contracts，数据库测试只能使用隔离测试库。

## 使用与运行

真实依赖入口见 module.yaml。宿主配置是唯一默认值来源，禁止在此增加应用入口或保存数据库凭据。生产生命周期与错误处理由现有宿主负责，测试异常必须直接报告。

测试消费方声明 `../iot-test-support` 为 test-dependency；测试支撑入口在 src/main/kotlin，测试入口在各功能的 src/test/kotlin。

## 验证

在 iot-platform 根执行 `./studio/kotlin build -m iot-tests` 与 `./studio/kotlin test -m iot-tests`；具体功能另执行 `./studio/kotlin test -m iot-<feature>`。Studio 独立构建将命令改为 `./kotlin`。此路径为仓库模块，尚未发布 Maven 制品。

