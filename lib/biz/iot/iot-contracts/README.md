# iot-contracts

IoT 契约模块：手写的实体/DTO/Service 契约与版本化数据库迁移。保持运行时契约模块身份 `:lib:biz:iot`，迁移文件名与内容不变。Studio 的代码生成器与元数据 contributor 已移除，契约源码直接维护在本模块 `src/main/kotlin`，不存在 `source-layout.properties` 或脚手架生成步骤。模块不依赖功能实现。

维护指南见 [AGENTS.md](AGENTS.md)。模块尚未独立发布，仓库路径为 `lib/biz/iot/iot-contracts`。

