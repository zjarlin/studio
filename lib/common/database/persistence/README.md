# 数据持久化

Maven 坐标：`site.addzero:persistence`。

提供 HikariCP、Flyway、Jimmer SQL Client 和适配协程调用的事务边界。

使用和维护入口见 [AGENTS.md](AGENTS.md)。

PostgreSQL 由 `DatabaseConfig.schema` 同时指定连接默认 schema 和 Flyway 默认 schema，默认值为
`public`。传入 `application-name` 这样的原始标识符即可，驱动和 Flyway 负责引用；不要在配置值外加 SQL
引号。连接归还后会恢复这一 schema。MySQL 继续由 JDBC URL 选择数据库，不应用此 schema 配置；
SQLite 使用 `jdbc:sqlite:` 与 `SQLiteDialect`，同样不应用 schema，用户名/密码留空。

`migrationIgnoreMissing` 用于「模块拆分后，数据库里已应用但当前制品不再携带」的迁移历史。开启后传入
`*:future` 与 `*:missing` 两条忽略规则：Flyway 的 `ignoreMigrationPatterns` 是覆盖语义，默认值只有
`*:future`，只配 `*:missing` 会把默认容忍度丢掉，反而让「数据库比制品更新」变成启动失败。已应用迁移的
checksum 冲突不在忽略范围内，仍会拦截。

SQL Client 注册统一的租户过滤器。继承 `BaseTenant` 的实体会按当前 `CallContext.visitTenantId` 自动隔离；调用上下文未指定访问租户时不附加租户条件。

`loaded(propertyName) { property }` 仅在不可变对象属性已加载时执行读取，避免业务模块重复调用底层加载状态 API。

## 实体基模型

`BaseEntity` 只组合主键与创建、更新时间，不绑定宿主的身份体系。需要系统用户对象审计的业务实体组合 `system-audit-model` 提供的 `BaseAudit`；需要保持宿主中性的标量操作人编号时组合 `BaseAuditIds`。

需要按领域隔离同构数据时组合 `BaseNamespace`。它只持久化中性的 `namespace` 代码；字典展示由宿主字段元数据配置，不在持久化模块硬编码字典类型。

需要接入通用关系图时，业务实体继承根组合 `BaseNode`，并在自身声明 `@Entity`、`@Table` 和 `@Inheritance`。`BaseNode` 提供雪花主键、名称、命名空间和 `nodeType` 判别字段，但不规定业务表名与继承存储策略。

关系图的有向边统一使用 `BaseNodeRelation` 和 `base_node_relation`。边保存通用的关系图编号、布局版本、起始节点编号、目标节点编号和关系类型；节点的命名空间负责现场隔离，边的布局版本负责保留现场关系变更。业务服务按节点编号加载自己的实体，不在通用模型中绑定具体节点表或业务方案。

自引用树实体继承 `BaseTreeNode<T>`。它统一提供 `parent`、`parentId`、`children`、公式化的 `leafFlag`，以及不入库的 `breadcrumbs`、`breadcrumbIds`；树构建器在组装响应时填充路径字段。

## 事务

`Transaction` 通过构造注入使用，可以直接调用；事务体保持为非挂起函数，避免 JDBC 事务跨协程线程漂移。

```kotlin
class ExampleService(
    private val transaction: Transaction,
) {
    suspend fun save(): Long = transaction {
        // 同一事务内执行 Jimmer 查询或变更
        1L
    }
}
```

默认传播行为是 `Propagation.REQUIRED`，也可以显式指定：

```kotlin
transaction(Propagation.REQUIRES_NEW) {
    // 在新事务中执行
}
```

## 单实例任务锁

`DatabaseLock.tryExecute(key) { ... }` 用于周期任务、设备采集等只允许一个执行者的场景：拿到锁执行并返回结果，未拿到锁立即返回 `null`。

- PostgreSQL 使用 `PostgresAdvisoryLock`，跨进程互斥。
- SQLite 桌面单实例使用 `InProcessDatabaseLock`，仅在同一进程内互斥；宿主必须确保同一个文件库只有一个应用实例。MySQL 不隐式降级为进程内锁，宿主需注册自己的实现。

调用方注入 `DatabaseLock`，由 `impl-database-ktor` 按 JDBC URL 选择实现。

## SQLite 迁移

Flyway 13 的 SQLite 支持在 `flyway-core` 内，无需额外依赖，`DatabaseRuntime.migrate` 可直接跑 SQLite 迁移。

SQLite 默认读取 `classpath:db/migration-sqlite`，缺少迁移位置时启动失败。
Ktor 宿主通过 `app.database.migrationLocations` 列表覆盖；PostgreSQL 的默认路径仍为 `classpath:db/migration`。
每个 SQLite 连接启用外键检查和 5000ms 忙等待；桌面配置使用单连接池。

注意：本仓库现有迁移集是 PostgreSQL 专用的（`COMMENT ON`、`ALTER COLUMN ... TYPE`、`DO $$`、`REGCLASS` 等），不能在 SQLite 上执行。SQLite 形态必须提供独立的迁移脚本，不要指向 `classpath:db/migration`。
