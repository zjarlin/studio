# `SqlClient.rawSql`：原生 SQL 入口

> 日常读写仍走 `db.reads()` / `db.queries()` / `db.writes()`。这个入口用于 ORM 表达不了的
> DDL、批量语句或诊断查询，不替代那几条带模型元数据的端口。

## 用法

```ts
const rows = await db.client().rawSql<readonly [number, string]>(
  'select id, label from widget where label = ?',
  ['first'],
)
```

事务里用会话上的同一个客户端：

```ts
await db.transaction(async ({ sql }) => {
  await sql.rawSql('insert into widget (id, label) values (?, ?)', [1, 'first'])
  const rows = await sql.rawSql('select id, label from widget')
})
```

占位符由 `rawSql` 在边界上归一，调用方**不要**读 `db.connection().placeholder`：

- 统一写裸 `?`（按出现顺序绑定）或编号 `?1` / `$1`（可重复使用同一个值）；
- PostgreSQL 收到裸 `?` 时改写成 `$n`，收到 `?n` 时改写成 `$n`；
- SQLite 保持裸 `?`，收到 `$n` / `?n` 时改写成位置 `?`，并把重复编号的参数按出现次数展开；
- 单引号字符串、双引号标识符、注释、`$tag$…$tag$` 与 `?|` / `?&` 里的 `?` 不会被改写。

这只是**占位符**归一，不是 SQL 翻译器。`now()` / `to_char()` / `::jsonb` /
`json_each()` 这类方言函数仍必须由 `tgm-ext` 的端口或片段构造器生成；裸 SQL 里
不要自己写 `if (dialect === 'sqlite')`。

列类型相关的片段用 `SqlDialect`：

```ts
import { SqlDialect } from '@zjarlin/tgm-ext/backend'

const d = new SqlDialect(() => db.connection().dialect)
d.jsonParam(b.add(payload))       // PG: ?::jsonb / SQLite: ?
d.idEquals('id', id, b)           // PG: id = ?::bigint / SQLite: CAST(id AS TEXT) = ?
d.nowExpr()                       // PG: now() / SQLite: unixepoch('subsec') * 1000
d.timestampText('recover_time')   // PG: to_char(... 'US') / SQLite: 原列
```

`timestampText()` 只处理 PG 的 `timestamp without time zone` 按 UTC 墙钟投影；
SQLite 的 `TIMESTAMP` 是弱类型，保持原列由业务侧处理。

## 返回形状

行是**数组**，列序就是 SQL 里的选择顺序，与上游 ts-grm 的 `DataRow = ReadonlyArray<any>` 一致：

| 语句 | 返回 |
| --- | --- |
| `select id, label from t` | `[[1, 'first'], [2, 'second']]` |
| `insert ... returning id, label` | `[[1, 'first']]` |
| `create table ...` / 不带 `returning` 的写 | `[]` |

不转换成对象行。事务内外保持同一种形状，调用方不必按「在不在事务里」换取值方式。需要按列名
取值时用 `namedResultOf(rows)`（它读驱动记在数组上的列名），不要再走 `db.query()` /
`connection.query()`。那两条只留给驱动自己的 `BEGIN`、迁移引擎和连库探活。

## 事务语义

- `db.client().rawSql(...)` 在**自己的短事务**里执行。上游 `SqlClient.execute()` 的
  `REQUIRED` 传播会让它加入已经打开的事务；池上没有事务时，则由上游开启并提交。
- `db.transaction(async ({ sql }) => …)` 里的 `sql.rawSql(...)` 直接落在该事务的连接上，
  能看到前面的未提交写；抛错时由驱动整体回滚。
- PostgreSQL 事务会话的 `rawSql` 不经过池，而是复用 `pool.connect()` 取到的那条 `PoolClient`。
  否则「事务里写完立刻用 rawSql 读」会读到池上另一条连接的旧快照。
- sql.js 配了文件位置时，池上 `rawSql` 写完立即落盘（与 `db.query()` 同一条判据）；
  事务里的写只在 `COMMIT` 之后落盘，回滚不会把未提交状态写进文件。
- sql.js 的「执行语句 + 写后落盘」在**同一个串行区间**内完成。只在执行上排队时，
  另一个事务能在 `COMMIT` 与 `export()` 之间开始，导出报 `SQLite is busy or locked`；
  回归用例是 `tests/raw-sql.test.ts` 的「写事务未提交时池上 rawSql 的落盘不会撞 export busy」。

## 为什么不是 `SqlClient.prototype.rawSql = …`

`@ts-grm/core` 的 `SqlClient` 是**接口**，`@ts-grm/sql` 没有导出 `newSqlClient()` 所用的运行时类。
因此 `SqlClient.prototype` 在运行时不存在，直接赋值无法覆盖 `newSqlClient()` 的产物。

当前实现是在两个驱动**构造客户端时**调用 `installRawSql()` 安装该方法，返回的 `GrmSqlClient`
类型带上 `rawSql`。本包公开的 `SqlClient` 契约就是 `@ts-grm/core` 的 `SqlClient` 与 `RawSqlClient`
的交叉类型，所以 `db.client()` 与 `session.sql` 都拿得到同一个入口。没有模块扩展，也没有在
`node_modules` 里打补丁（`bun install` 后补丁会消失）。

上游若导出运行时类或直接提供原生 SQL API，`sql-client-extension.ts` 可以退化成一次转接；调用方签名不变。
