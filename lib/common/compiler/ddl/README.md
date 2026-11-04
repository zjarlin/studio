# DDL 编译器

本模块把已校验的低代码 LSI 编译为中性的数据库结构模型，实体表、继承表和多对多中间表使用同一份结构事实源。`DdlMigrationCompiler` 额外生成 Studio 预览使用的不可变 Flyway 候选文件；本模块不执行目标数据库迁移。维护约束见 [AGENTS.md](AGENTS.md)。

`SqliteDdlRenderer` 消费相同的结构操作，支持建表、联合主键、整数自增、索引及安全追加列。
它修正当前发布方言的联合主键和 AUTOINCREMENT 语法，时间列保留 JDBC 兼容 affinity。
未知类型、无默认值的非空追加列、表达式默认值以及需要重建表的 ALTER 均明确失败；
必须另写并验收显式 Flyway 数据迁移，不能把空 SQL 当作已完成的升级。

`SqliteSchemaDiff.plan(connection, desired)` 接收调用方管理的 SQLite 连接，只读检查现有结构，
复用共享结构规划器生成建表和安全加列。它在独立内存库中解析期望 DDL，核对实际默认值、
主键顺序、可空性、自增和生成列后才复用 LSI 语义；不会把期望值强行覆盖到实际结构上。
命令入口和文件快照配置见 [source-generation](../../../build-tools/source-generation/README.md)。
