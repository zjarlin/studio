# database-transfer Agent 使用指南

`@zjarlin/database-transfer` 是宿主机与插件共用的数据库快照能力，只支持
PostgreSQL 与 SQLite。公共入口在 `shared/index.ts`，运行时实现与方言适配都在 `backend/`。

## 边界

- 调用方只依赖 `DatabaseTransfer.export()` / `DatabaseTransfer.import()` 与
  `DatabaseTransferDocument`，不要在外层拼 `pg_dump`、`pg_restore`、`sqlite3` 命令。
- SQL 占位符统一写 `?`：宿主 `Database` 端口负责把它转换为 PostgreSQL 的 `$n`。
- PostgreSQL 方言的 schema 默认只有 `public`；SQLite 固定只处理 `main`。
- 快照只恢复表结构已一致的目标库的数据，不负责建表、迁移或跨方言转换；列集合不一致必须拒绝。
- 快照属于高敏感完整数据，HTTP 出口必须要求已登录管理员并限制大小，不能退化为匿名公开下载。
- 恢复是覆盖式事务：SQLite 通过延迟外键校验支持任意表序，PostgreSQL 按外键拓扑顺序写入并在提交前重置序列。
