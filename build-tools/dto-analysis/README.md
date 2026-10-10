# DTO analysis

DTO 与源码归属分析读取当前模块源码/编译产物，并通过 JDBC 从 PostgreSQL 读取元数据，不读取 `metadata.json`，不运行 Flyway。三个任务均关闭执行避让，数据库编辑后下次分析立即生效。

`developmentDatabaseConfig` 可指向本地 YAML；环境变量为 `METADATA_DB_JDBC_URL/USERNAME/PASSWORD/SCHEMA`。数据源解析与 source-generation 共用 `LowcodeMetadataDatabaseConfig.fromConfiguration`。

`analyzeDtoModels` 输出结构复用报告；`analyzeBusinessSourceOwnership` 输出归属报告；`verifyBusinessSourceOwnership` 对未归属源码报错。报告是分析结果，不作为后续编译的元数据来源。
