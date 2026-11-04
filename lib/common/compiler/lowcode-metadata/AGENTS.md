# 低代码元数据读取与校验

本模块入口为 `lib/common/compiler/lowcode-metadata/module.yaml`，对外提供 `LowcodeMetadata`、`LowcodeMetadataDatabaseConfig.fromConfiguration(path, environment)` 和 `LowcodeMetadataDatabaseReader.read(config, requiredContributorIds)`。消费方仍使用仓库依赖，不虚构已发布制品版本。

元数据唯一来源是 PostgreSQL；构建不得读取、输出或打包元数据 JSON 文件快照。配置用 `METADATA_DB_*` 或本地 `metadataDatabase.*`，无独立配置时兼容 `DB_*` 和 `database.*`，schema 默认 `code_studio`，与 Studio 编辑控制面一致。SQLite 是桌面运行时业务库，不能作为构建元数据源。

Reader 使用 JDBC、只读可重复读事务和显式 schema，确认指定 contributor 已安装，再读取完整目录。模块直接依赖 PostgreSQL JDBC 驱动并创建只读连接；配置 YAML 使用 Kaml，生成器不依赖宿主服务。正常读取不执行 DDL 或 Flyway，错误透传；连接和事务在读取结束时释放。PG 自身缓冲负责重复查询加速，不缓存文件或跨构建保留过期目录。

生成 Kotlin、契约 SQL、SQLite 种子归各产物编译器；生产运行时消费这些产物，不访问元数据 PG。`restrictToContributors` 保留贡献者与函数依赖过滤；旧元数据文件快照及其编解码 API 已移除。

路由 `listHiddenFields` 默认为空集合，只影响生成列表的标量字段展示（包括继承字段）；不修改表单可写性、详情或数据库字段。JSON reader 与 `LsiLowcodeRoute` 共用该属性，具体字段存在性由前端编译器验证。

从宿主根运行 `./studio/kotlin test -m lowcode-metadata -m source-generation -m lowcode-contract-migration`。PG 端到端测试入口为 `build-tools/source-generation/test/JdbcMetadataBuildTest.kt`，使用随机 schema 与 `METADATA_TEST_*` 连接；不要在共享生产 schema 安装测试数据。
