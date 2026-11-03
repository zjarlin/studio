# iot-contracts

IoT 元数据 contributor、生成实体/DTO/Service 契约和数据库迁移。保持 contributor ID `iot` 与运行时契约模块身份 `:lib:biz:iot`，版本化 SQL 文件及内容不变。`source-layout.properties` 将可编辑 Controller/ServiceImpl 按包名写到相邻功能模块；未登记包名必须失败，禁止把脚手架生成回本模块。模块不依赖功能实现。通过 PostgreSQL 只读生成，不保存元数据快照。

维护指南见 [AGENTS.md](AGENTS.md)。模块尚未独立发布，仓库路径为 `lib/biz/iot/iot-contracts`。

