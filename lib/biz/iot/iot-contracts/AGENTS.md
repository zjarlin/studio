# iot-contracts 使用指南

IoT 契约模块：手写的实体/DTO/Service 契约与版本化数据库迁移。保持运行时契约模块身份 `:lib:biz:iot`，迁移文件名与内容不变。Studio 的代码生成器与元数据 contributor 已移除，契约源码直接维护在本模块 `src/main/kotlin`，不存在 `source-layout.properties` 或脚手架生成步骤。模块不依赖功能实现。

## 使用与运行

真实依赖入口见 module.yaml。宿主配置是唯一默认值来源，禁止在此增加应用入口或保存数据库凭据。生产生命周期与错误处理由现有宿主负责，测试异常必须直接报告。

宿主通过父聚合模块消费本模块，单独声明依赖示例为 `//studio/lib/biz/iot/iot-contracts`。契约源码是手写 Kotlin，直接在本模块修改；Studio 代码生成器已移除，没有 `codeStudioSync` 步骤。

## 验证

在 iot-platform 根执行 `./studio/kotlin build -m iot-contracts` 与 `./studio/kotlin test -m iot-tests`；具体功能另执行 `./studio/kotlin test -m iot-<feature>`。Studio 独立构建将命令改为 `./kotlin`。此路径为仓库模块，尚未发布 Maven 制品。
