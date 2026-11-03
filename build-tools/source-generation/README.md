# Source generation

所有元数据构建任务直接通过 JDBC 读取 PostgreSQL。模型、字典、DTO、路由、函数和常量不再以 `src/main/lowcode-metadata/metadata.json` 为来源，也不会写入 JAR 的 `META-INF/code-studio/snapshots/`。旧 JSON 和快照读写器已移除；测试验证 JDBC 读取与实际生成的运行时产物。

## 数据源

优先配置 `METADATA_DB_JDBC_URL`、`METADATA_DB_USERNAME`、`METADATA_DB_PASSWORD`、`METADATA_DB_SCHEMA`，或 ignored `.code-studio/local.yaml` 的 `metadataDatabase.url/username/password/schema`。没有独立数据源配置时兼容 `DB_JDBC_URL/USERNAME/PASSWORD` 和 `database.*`；只接受 PG 地址，元数据 schema 默认 `code_studio`，与 Studio 编辑控制面一致。业务 `DB_SCHEMA` 不影响构建元数据。CI 必须注入可读的元数据 PG 连接。凭据不进入任务参数、生成产物或 Git。

每个读取任务用 `ExecutionAvoidance.Disabled` 每次执行，在一个只读、可重复读 JDBC 事务内读取所有元数据；不能因源码文件未变化而跳过数据库查询。重复读取依靠 PostgreSQL shared buffers、操作系统页缓存和已有索引加速，不维护 TTL 缓存或文件回退。数据库不可用、缺少 contributor、元数据不完整时构建失败。构建期间跨任务的编辑不共享同一个数据库事务，发版时应暂停该控制面的元数据编辑。

普通编译、契约打包、`codeStudioSync` 和 SQLite 候选只读 PG，不创建 schema、不自动运行 Flyway。`refreshCodeStudioMetadata` 保留为显式安装历史控制面迁移的命令，不导出文件，也不应作为日常编辑的后置步骤。正常元数据编辑使用 Studio API。

## Contributor 与生成

模块 manifest 位于 `META-INF/code-studio/contributor.json`。源码依赖通过 `.code-studio/contributors.json` 和 `manifest.requires` 解析；中央制品通过 Toolchain Classpath 提供 manifest、目标 profile、模板和历史迁移，不要求元数据快照。重复 contributor、依赖缺失、迁移版本冲突和路径穿越仍会失败。

`generationTargetProfile` 和 `sourceTemplateDirectory` 保留为宿主符号映射与源码模板输入。源码归属不同于业务归属时使用 `sourceContributorIds: [system-user]` 等显式 ID；外部模型只参与实体目录，不引入其路由或功能反向依赖。

普通构建将可推导源码放在任务输出。`./kotlin task ':module:codeStudioSync'` 是首次创建或校验可编辑 Controller、ServiceImpl 的源码同步入口；不会覆盖手写实现。

## 一个 contributor 拆为多个实现模块

`sourceLayout` 可指向 properties 文件，键为 Kotlin 包名前缀，值为相对该文件的源码根目录，例如 `example.device=../device/src/main/kotlin`。最长包前缀优先；不存在归属时立即失败。构建校验与 `codeStudioSync` 使用同一分区规则，空分区仍检查过期脚手架。跨模块源码校验每次执行，不因 contributor 自身源码未变而跳过。

生成实体、DTO、Service 接口保留在 contributor 所在契约模块；各功能模块只消费它，契约模块不依赖实现。历史模块迁移时可用 `runtimeContractModule: ":lib:biz:iot"` 显式保留运行时契约 SQL 的身份，避免改名后重复安装契约。此设置不改变 contributor ID、索引校验或 Kotlin 实现模块的依赖关系。

验证：在 Studio 根运行 `./kotlin test -m source-generation`，分区行为见 `test/EditableSourceLayoutTest.kt`。

## SQLite 运行

桌面与浏览器消费同一份编译结果。构建时仍需 PG，安装后只使用本地 SQLite，不需要 PG。`packageCodeStudioContributor` 从同一次 JDBC 读取生成 PG 和 SQLite 两种运行时契约 SQL，并保留模板、manifest 和历史迁移；不携带元数据 JSON。

`./kotlin do generateCodeStudioSqliteBaseline -m <module>` 直接读取 PG，输出 `candidate.sql` 和适用的 `dictionary-seed.sql`。审核后分配新的不可变 SQLite Flyway 版本；不要覆盖已发布迁移。字典枚举和运行时目录亦由同一 PG 元数据编译成 Kotlin。

## SQLite 增量候选

已有桌面应用使用 `generateCodeStudioSqliteMigration`。在需要生成迁移的模块配置：

```yaml
plugins:
  source-generation:
    sqliteSchemaSnapshot: //.code-studio/schema-snapshots/application.db
```

该路径必须是 SQLite backup 输出或关闭连接并 checkpoint 后得到的独立文件，不能直接
指向正在使用的应用数据库，也不能只复制活动库的主文件而遗漏 WAL。任务拒绝同目录的
`-wal` 和 `-journal`，并以只读、immutable 方式打开快照，不创建目标库、不修改业务数据。
快照文件本身是显式 `@Input`，替换快照后构建任务会重新生成，不能只靠环境变量切换目标。

```sh
./kotlin do generateCodeStudioSqliteMigration -m <module>
```

输出为 `build/tasks/_<module>_generateCodeStudioSqliteMigration@source-generation/candidate/candidate.sql`。
目标模型直接来自 PostgreSQL；SQLite 文件仅提供当前结构，不是元数据来源。
结构比对覆盖当前模块拥有的表和列；额外的表、列及手工约束保留，不代表整个库没有其他差异。
结构一致时只输出说明注释。建表和安全加列会生成候选，已有列的类型、默认值、可空性、主键、
自增或生成列变化会失败；索引/外键、STRICT/WITHOUT ROWID/虚拟表和表重建仍须显式迁移。

审核后将候选添加为新的 `db/migration-sqlite/V<唯一版本>__<说明>.sql`，通过 Flyway 在实际
应用升级中执行和验证。该命令不会执行候选，也不会覆盖已发布迁移。原有
`generateCodeStudioMigration`、`verifyCodeStudioSchema` 和 Studio 编辑控制面仍使用 PostgreSQL。

## 验证

从宿主根执行 `./kotlin test -m source-generation -m lowcode-metadata -m lowcode-contract-migration`。
`JdbcMetadataBuildTest` 通过 `METADATA_TEST_JDBC_URL/USERNAME/PASSWORD` 连接 PG，只创建随机测试 schema 并在结束时清理。它验证 schema 隔离、缺失 contributor 拒绝、数据库编辑即时生成、旧 JSON 被忽略以及 JAR 资源无快照。生产构建、目标前端与桌面冒烟仍需单独验证。
