# Source generation

Kotlin Toolchain 插件从模块内固定的 `META-INF/code-studio/contributor.json` 读取稳定贡献者 ID，并从 `src/main/lowcode-metadata/metadata.json` 离线编译当前应用或库拥有的源码。插件不会扫描宿主仓库寻找其他模块。`generationTargetProfile` 指向 JSON 格式的 `GenerationTargetProfile`；生成结果中的宿主运行时符号必须由它显式覆盖。`sourceTemplateDirectory` 指向 `.code-studio/templates`，作为 Controller、Service 和定时任务可编辑脚手架的确定性构建输入。

Profile 的稳定语义键为 `runtime.persistence-model-package`、`runtime.lowcode-package`、`runtime.web-package`、`runtime.core-package`、`runtime.audit-principal` 和 `runtime.dictionary-annotation`。可选 Agent 扩展必须同时声明 `capabilities: ["agent"]`、`extension.agent-package` 和 `runtime.core-package`；未启用时不会生成 Agent 适配源码。

普通编译通过 `compileCodeStudioSources` 和 `generateCodeStudioSources` 写入任务输出目录，全程不创建数据源也不运行 Flyway。元数据变更后显式运行 `refreshCodeStudioMetadata`，重放核心迁移和当前 contributor 的 `manifest.requires` 传递闭包，再更新提交到 Git 的 canonical snapshot。源码 contributor 只从仓库级 `.code-studio/contributors.json` 读取；中央 contributor 由 Toolchain 独立 `Classpath` 解析并从 `resolvedFiles` 读取，不扫描仓库，也不自行实现 Maven 解析。相同 ID 同时出现在源码索引和中央 JAR 时直接失败。输入未变化时 Kotlin Toolchain 不会删除或重写任何生成输出。

若模型的业务 contributor 与实体源码 contributor 不同，模块必须在 `sourceMetadataSnapshots` 中显式列出包含该模型的 snapshot。该列表是 Kotlin Toolchain 任务输入：上游 snapshot 变更会精确使生成失效，但不会引入数据库连接或隐式全仓扫描。

索引格式固定为：

```json
{
  "formatVersion": 1,
  "contributors": {
    "example.library": "lib/example-library"
  }
}
```

`codeStudioSync` 是唯一写入宿主 Kotlin 源码树的入口，只用于首次创建可编辑 Controller、ServiceImpl 和约定文件：

```shell
./kotlin task ':module:codeStudioSync'
```

历史元数据 SQL 只从 `src/main/lowcode-metadata/db/studio/migration` 打包到 manifest 声明的 classpath location；原业务 `db/migration` 不会混入。每个 JAR 同时携带 `META-INF/code-studio/snapshots/<id>.json`、canonical `META-INF/code-studio/target-profile.json` 和 `META-INF/code-studio/templates/<id>/*`。Studio 预览按 contributor ID 读取同一模板，避免与构建结果分叉。普通编译直接合并 JAR snapshot；refresh、候选迁移和 schema 校验先把中央迁移按排序后的安全相对路径解压到任务输出，中央 snapshot 始终只读。Studio 元数据与 AutoDDL 统一使用应用数据库配置 `DB_JDBC_URL`、`DB_USERNAME`、`DB_PASSWORD`。
## SQLite 离线基线

`./kotlin do generateCodeStudioSqliteBaseline -m <module>` 从当前模块版本化的
`src/main/lowcode-metadata/metadata.json` 生成首次建库候选，不连接 Studio PostgreSQL。
输出位于 `build/tasks/_<module>_generateCodeStudioSqliteBaseline@source-generation/candidate/`，
包含 `candidate.sql`，字典表所属模块另有 `dictionary-seed.sql`。

审核后将候选保存为模块 `src/main/resources/db/migration-sqlite/V<唯一版本>__<说明>.sql`。
已经发布的基线不可重写；后续结构和种子更新使用新版本迁移。基线命令不能用于升级已有库。
运行时契约的两种方言资源仍由 `packageCodeStudioContributor` 从同一份元数据生成。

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
任务从同一份版本化元数据快照读取目标模型，无需 PostgreSQL 连接或数据库凭据。
结构比对覆盖当前模块拥有的表和列；额外的表、列及手工约束保留，不代表整个库没有其他差异。
结构一致时只输出说明注释。建表和安全加列会生成候选，已有列的类型、默认值、可空性、主键、
自增或生成列变化会失败；索引/外键、STRICT/WITHOUT ROWID/虚拟表和表重建仍须显式迁移。

审核后将候选添加为新的 `db/migration-sqlite/V<唯一版本>__<说明>.sql`，通过 Flyway 在实际
应用升级中执行和验证。该命令不会执行候选，也不会覆盖已发布迁移。原有
`generateCodeStudioMigration`、`verifyCodeStudioSchema` 和 Studio 编辑控制面仍使用 PostgreSQL。
