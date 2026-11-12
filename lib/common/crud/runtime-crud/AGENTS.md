# Runtime CRUD 使用指南

本模块对已有 PostgreSQL 或 SQLite 表提供运行时 CRUD。仅受信后端写入资源定义；浏览器不选择表或 SQL。模块不创建或修改业务表，不负责 UI、认证实现、数据库连接池或宿主响应包装。

## 公共 API

模块尚未发布，宿主从仓库依赖 studio/lib/common/crud/runtime-crud 引用。

- RuntimeResourceStore(dataSource, mapper)：initialize() 创建登记表；save(ObjectNode)、get(code)、list() 管理资源定义。
- JdbcRuntimeCrud(dataSource, store, mapper)：resources(context)、metadata(code, context)、page(code, context, query)、create(code, context, row)、update(code, context, row)、delete(code, context, id)。
- RuntimeCrudController(crud, contextProvider, mapper)：实现通用 Controller，routeKey 为 /runtime-crud。

资源定义包含 code、table、id、tenantColumn、permissions 与 Avue 原生 option。列可以声明 storage 存储映射；它不会暴露在 metadata 响应中。未声明时使用 prop 作列名并按 Avue type 推断类型。

`storage.create` / `storage.update` 是**列级写入白名单**，metadata 会把它们翻译成 Avue 自己的 `addDisabled` / `editDisabled`（浏览器拿不到 storage）。写入侧口径是「忽略」而非「拒绝」：Avue 是整表单提交，编辑弹窗必然带上创建时间这类只读列，若按字段拒绝，则任何含只读列的资源都无法编辑。未登记的 prop 仍然拒绝。

```kotlin
val store = RuntimeResourceStore(dataSource, mapper)
store.initialize()
store.save(mapper.readTree(definitionJson) as ObjectNode)
val crud = JdbcRuntimeCrud(dataSource, store, mapper)
val controller = RuntimeCrudController(crud, callContextProvider, mapper)
```

## 生命周期与错误

登记仅保存配置，目标表及列必须预先存在。每次调用都依赖当前 CallContext。未登录、无权限、资源或行不存在、参数非法、数据库约束冲突分别映射为 401、403、404、400、409；宿主须安装统一异常翻译。租户列由服务端访问上下文填充，并参与查询、更新、删除条件。

数据库标识符通过严格白名单验证，数据值使用 JDBC 参数。宿主提供 PostgreSQL 或 SQLite 数据源、认证上下文及 JSON 序列化。

## 验证

从宿主根目录运行：

```bash
./studio/kotlin test -m runtime-crud
```

测试通过 SQLite 临时文件数据库并经 Ktor testApplication 调用真实 Controller。没有 PostgreSQL 连接时，不可将 SQLite 结果视作 PostgreSQL 集成验证。
