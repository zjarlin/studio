# 运行时契约迁移编译器

仓库依赖入口为 `lib/common/compiler/lowcode-contract-migration/module.yaml`。
本模块消费 `LsiLowcodeRoute`、`LsiLowcodeContract`，负责确定性序列化、SQL 转义及 Flyway
Repeatable 迁移渲染，不读取业务数据库、不负责实体建表或 Studio 控制面的元数据迁移。

## 公共 API

`LowcodeRuntimeContractMigrationGenerator.generate(targetModule, routes, contracts, dialect)`
默认生成 PostgreSQL 的 `db/migration` 资源；`LowcodeRuntimeContractDialect.SQLITE`
生成 `db/migration-sqlite` 资源。两者消费同一份 LSI，不维护第二份路由元数据。

`LowcodeRuntimeContractMigrationParser.parse(sql)` 读取本生成器的两种格式，用于构建校验；
它不是通用 SQL 解析器。SQLite 使用生成器写入的方言标识，不能删除该标识。

## 迁移契约

快照按 target_module 删除旧条目，再写入排序后的完整快照；空快照也必须删除旧条目。
SQLite JSON 使用转义后的文本字面量，不使用 PostgreSQL DO 块、dollar quoting 或 JSONB cast。
表由 `lowcode-runtime` 的版本化迁移创建，SQLite 缺少表时必须失败；不得跳过契约写入。

Studio 的 source-generation 构建插件已移除：本生成器不再有自动打包钩子，生成资源由调用方显式
写入目标模块的 `db/migration` 与 `db/migration-sqlite`。只修改本生成器或 LSI 来源，不修改各功能库中的可推导 SQL。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根执行 `./studio/kotlin test -m lowcode-contract-migration`。
SQLite 用真实文件库和 Flyway 验证首次写入、更新、删除、模块隔离及 SQL/JSON 字符转义；
这不代替实体 schema、Jimmer 查询或完整业务应用的集成验证。
