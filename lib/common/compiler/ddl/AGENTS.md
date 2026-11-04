# DDL 编译与 SQLite 候选迁移

仓库依赖入口为 `//studio/lib/common/compiler/ddl`。`DdlCompiler.compile(models)` 将低代码 LSI
编译为 `AutoDdlSchema`；复用 `ddlgenerator-core` 的模型、操作和结构规划器，不重新建立模型中间层。
`DdlMigrationCompiler` 保留 PostgreSQL Studio 预览契约。SQLite JDBC 由模块以 runtime-only 提供。

`SqliteDdlRenderer.render(operations)` 支持建表、索引与安全加列，使用统一的物理类型映射。
未知类型、外键、sequence、危险加列及不支持的 ALTER 必须失败，不可静默忽略。

`SqliteSchemaDiff.plan(connection, desired)` 只读检查宿主提供的 SQLite 连接。
它将期望 DDL 交给独立内存 SQLite 解析，与实际 `main` schema 的列元数据比对后，
再调用共享规划器生成建表或安全加列。注释、长度精度等 SQLite 不存储的语义不制造重复差异；
默认值、可空性、主键顺序、自增和生成列不能用期望值覆盖。日期声明保留 JDBC 读写语义。
目标未建模的表、列与约束保持不动，不能据此声明整个数据库和模型完全相等。

该 API 不执行目标数据库迁移。连接一致性、只读打开、事务、快照与关闭由调用方负责。
现有列变化、STRICT/WITHOUT ROWID 表、视图、虚拟表及模型声明的外键/索引增量需要显式迁移。
复用 `source-generation` 的 `generateCodeStudioSqliteMigration` 接入构建任务；输入应是
SQLite backup 输出的独立文件，不能裸拷贝仍含 WAL 的活动数据库。

在宿主根目录执行 `./studio/kotlin test -m ddl`。测试使用真实 SQLite，覆盖生成后无差异、
只读快照不变、保留已有数据的加列以及结构冲突拒绝。应用升级还需运行真实 Flyway 与业务验收。
