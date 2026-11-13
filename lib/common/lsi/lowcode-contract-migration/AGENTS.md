# 运行时契约快照解析

仓库依赖入口为 `lib/common/lsi/lowcode-contract-migration/module.yaml`。
本模块消费 `LsiLowcodeRoute`、`LsiLowcodeContract`，**只解析**已经写在功能模块里的 Flyway
Repeatable 快照；不读取业务数据库、不负责实体建表，也不再渲染 SQL。

## 公共 API

```kotlin
LowcodeRuntimeContractMigrationParser.parse(sql): LowcodeRuntimeContractSnapshot
```

返回 `routes: Map<String, LsiLowcodeRoute>`（键是 `modelCode`）与
`contracts: Map<String, LsiLowcodeContract>`（键是 `contractCode`）。方言由文件头
`-- SQL 方言: SQLITE` 判定：SQLite 用单引号字面量并把内部 `'` 转义为 `''`，PostgreSQL 用
`$lowcode$…$lowcode$::JSONB`。它不是通用 SQL 解析器。

## 快照契约（手工维护）

- 快照按 `target_module` 先删后写，整模块一份，`INSERT … ON CONFLICT (contract_key) DO UPDATE`。
- 空快照也必须保留 `DELETE`，否则删掉的模型会残留在库里。
- 表 `lowcode_runtime_contract` 由 `lowcode-runtime` 的版本化迁移创建；SQLite 缺表时必须失败，不得跳过写入。

## 退役说明

`LowcodeRuntimeContractMigrationGenerator`、`LowcodeRuntimeContractDialect` 及其
SQLite/PostgreSQL 渲染测试已删除。**不要再引入生成器**：契约快照就是功能模块里那两份
`db/migration/R__*.sql` 与 `db/migration-sqlite/R__*.sql`，需要变更时直接改它们。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根执行 `./studio/kotlin test -m lowcode-contract-migration`
（当前模块无测试，由消费方 `lowcode-runtime` 的 `SqliteRuntimeContractResolverTest` 与各功能模块的
`RuntimeLowcodeContractTestSupport` 覆盖真实解析）。改解析器时必须跑
`./studio/kotlin test -m lowcode-runtime` 与受影响功能模块。
