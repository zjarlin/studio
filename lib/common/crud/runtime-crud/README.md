# Runtime CRUD

受信后端登记 Avue 原生配置，宿主使用 Ktor Controller 对已有 PostgreSQL 或 SQLite 表执行 CRUD。

- [Agent 使用指南](AGENTS.md)
- [RuntimeResourceStore](src/main/kotlin/site/addzero/platform/crud/runtime/RuntimeResourceStore.kt)
- [JdbcRuntimeCrud](src/main/kotlin/site/addzero/platform/crud/runtime/JdbcRuntimeCrud.kt)
- [RuntimeCrudController](src/main/kotlin/site/addzero/platform/crud/runtime/RuntimeCrudController.kt)

元数据响应的 `option.rowKey` 由服务端登记的 `id` 统一给出，供 Avue 操作与组态字段绑定使用，避免自定义主键被误当作 `id`。
