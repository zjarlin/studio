# @zjarlin/database-transfer

PostgreSQL / SQLite 数据库快照的统一抽象。业务与宿主只调用同一份
`DatabaseTransfer`，方言差异、元数据读取、批次大小、标识符转义和恢复顺序留在本包。

## 入口

| 入口 | 职责 |
| --- | --- |
| `@zjarlin/database-transfer/shared` | 快照文档、调用接口与资源上限的纯类型契约 |
| `@zjarlin/database-transfer/backend` | `createDatabaseTransfer()`、文本编解码、错误分类与两种方言适配 |

## 最小用法

```ts
import { createDatabaseTransfer, serializeDatabaseTransfer } from '@zjarlin/database-transfer'

const transfer = createDatabaseTransfer(database, {
    schemas: ['public'],
    maxBytes: 32 * 1024 * 1024,
})

const snapshot = await transfer.export()
const text = serializeDatabaseTransfer(snapshot)
await transfer.import(snapshot)
```

`database` 实现宿主的 `Database` 查询端口（`?` 占位符）、`dialect` 与
`transaction()`。SQLite 只导出 `main` 中 `type = 'table'` 的表，排除
`sqlite_*`、virtual/shadow table 与生成列；PostgreSQL 导出指定 schema 的普通表、分区根表，
排除扩展拥有的对象和生成列。导出使用只读快照事务；SQLite 在首次读取时固定视图，
PostgreSQL 使用 `REPEATABLE READ READ ONLY`。

## 快照格式

文件是 UTF-8 JSON：

```json
{
  "format": "zjarlin.database-transfer",
  "version": 1,
  "dialect": "sqlite",
  "exportedAt": "2026-12-18T01:02:03.000Z",
  "tables": [
    { "schema": "main", "name": "sample", "columns": ["id", "name"], "rows": [[1, "alpha"]] }
  ]
}
```

普通 JSON 无法保留 `bigint`、日期、二进制与 `NaN` 等值，因此这些值使用带
`$databaseTransferType` 的显式标记。恢复前会拒绝错误格式、重复表/列、行宽不匹配、方言不一致、
结构变化与超限文件；所有数据替换在一个事务内完成，失败自动回滚。

## 恢复语义与边界

- PostgreSQL：先 `TRUNCATE ... RESTART IDENTITY`（不级联），再按父表到子表顺序批量写入；
  `GENERATED ALWAYS AS IDENTITY` 列使用 `OVERRIDING SYSTEM VALUE`，最后按最大值推进
  identity/serial 序列。存在不可排序的外键环时显式失败，而不是绕过约束。
- SQLite：一个事务内开启 `PRAGMA defer_foreign_keys`，清空目标表与 `sqlite_sequence` 后写入，
  提交时统一校验外键；生成列不参与 INSERT。
- 快照只包含业务数据，不含表结构迁移、索引、触发器、权限、角色、复制配置或数据库外配置。
  目标库必须已经完成兼容迁移且表与列完全一致；不承诺 PostgreSQL 与 SQLite 之间互导。
- HTTP 调用方必须自己限制为已登录管理员，并在恢复前做不可逆确认；本库不提供网络服务器。
