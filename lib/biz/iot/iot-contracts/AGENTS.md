# iot-contracts 使用指南

IoT 元数据 contributor、生成实体/DTO/Service 契约和数据库迁移。保持 contributor ID `iot` 与运行时契约模块身份 `:lib:biz:iot`，版本化 SQL 文件及内容不变。`source-layout.properties` 将可编辑 Controller/ServiceImpl 按包名写到相邻功能模块；未登记包名必须失败，禁止把脚手架生成回本模块。模块不依赖功能实现。通过 PostgreSQL 只读生成，不保存元数据快照。

## 使用与运行

真实依赖入口见 module.yaml。宿主配置是唯一默认值来源，禁止在此增加应用入口或保存数据库凭据。生产生命周期与错误处理由现有宿主负责，测试异常必须直接报告。

宿主通过父聚合模块消费本模块，单独声明依赖示例为 `//studio/lib/biz/iot/iot-contracts`。元数据生成/同步执行 `./studio/kotlin do codeStudioSync -m iot-contracts`。不要手改生成实体；修改可编辑脚手架必须保留签名。

## 验证

在 iot-platform 根执行 `./studio/kotlin build -m iot-contracts` 与 `./studio/kotlin test -m iot-tests`；具体功能另执行 `./studio/kotlin test -m iot-<feature>`。Studio 独立构建将命令改为 `./kotlin`。此路径为仓库模块，尚未发布 Maven 制品。
