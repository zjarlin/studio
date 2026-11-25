# platform-db Agent 使用指南

`@zjarlin/platform-db` 是 **连接原语**：PostgreSQL 与 sql.js 两个方言的参数化查询、
事务、文件落盘端口。**没有 ORM、没有实体注册表、没有 Cordis 服务。**

## 谁用它、谁不用

用它（「建表之前」或「只有裸 SQL」的场合）：

- `@zjarlin/system-database` 的迁移引擎（Flyway 兼容层、`sql ?` → `$n` 的方言转换）；
- 宿主启动门禁 `backend-ts/src/database/runtime.ts`（migrate → connect → prepare → listen）；
- 宿主建 sql.js 内存库的那条装配（`backend-ts/src/database/runtime.ts` 与契约测试夹具）。

**不用它**：任何业务读写。业务走 `@zjarlin/grm-db` 的模型与端口
（`queries` / `reads` / `inserts` / `updates` / `deletes` / `pages`），
由 `GRM_DB` 这个 DI token 注入。

## 为什么这里没有 TypeORM 了（2026-12-05）

本包曾是 TypeORM 适配层，还带一张按 owner 分组的实体注册表与一个 `Db` Cordis 服务。
迁移到 ts-grm 之后那两半**零消费者**：

```bash
$ grep -rn 'setEntities\|addEntities\|removeEntities\|entityNames' --include='*.ts' \
    studio/packages backend-ts/src | grep -v platform-db/
（只剩「迁移前这里是 …」的历史注释）
$ grep -rn '\.manager()\|\.repository(' --include='*.ts' studio/packages backend-ts/src \
    | grep -v platform-db/
（同上）
$ grep -rn 'DB_CONNECTION\|ctx.db\b\|\.plugin(Db,' --include='*.ts' studio/packages backend-ts/src \
    | grep -v platform-db/
（零命中）
```

留着的实际代价是「同一个库里两套写路径」：TypeORM 的 `Repository` 与 `grm-db` 的
`inserts/updates` 各拼一份 SQL，方言差异（bigint 的 CAST、`ilike` 的转义、`returning`
的支持面）在两处各自演化。所以整层删掉。

顺带解决了两条老坑：

- 传给 TypeORM 字节时它会 `new sqlite.Database(bytes)` **复制**一份新库
  （`typeorm/driver/sqljs/SqljsDriver.js:214-224`），于是"迁移跑在一份、业务读写在另一份"，
  症状是迁移建了 129 张表、第一条业务查询却是 `no such table`。现在直接持句柄，没有复制。
- TypeORM 的 sqljs 驱动要用全局 `window.SQL`，浏览器装配必须先把模块挂到 `globalThis`。
  现在建库工厂是连接参数（`sqlJs`），没有隐式全局。

## 契约（`backend/contract.ts`）

| 成员 | 语义 |
| --- | --- |
| `query(text, params)` | 参数化 SQL；返回 `{ rows, affected }`。**判断写命不命中用 `affected`**，不是 `rows.length`（无 `RETURNING` 的 DELETE 恒为 0 行，曾经因此永远报 404） |
| `transaction(fn)` | `BEGIN` / `COMMIT` / `ROLLBACK` 由驱动负责；`fn` 收到 `{ query }`，同一会话 |
| `sqlJsDatabase()` | sql.js 方言的内存库句柄（其余方言不提供这个成员） |
| `persist()` | sql.js 落盘（给了 `location` 才有） |
| `close()` | 关池 / 最后一次落盘；**不关调用方交进来的 sql.js 句柄** |

连接参数里两项是 sql.js 专用，都刻意不做默认值：

- `sqlJs`（`{ Database }` 模块）：本包**不 import `sql.js`** —— wasm 从哪来由宿主决定
  （Vite 的 `?url` / CDN / 内联 base64），写死任何一种都会让另一个宿主拿到 404。
- `persistWriter` / `fileReader`：本包**不 import `node:fs`** —— `backend/` 整个进浏览器产物，
  静态 import 会让 Vite 标成 externalized、把调用点变成 `undefined`，缺陷只在写盘那一刻才炸。
  Node 实现见 `drivers/sqlite-file-writer`（`nodeSqliteFileWriter` / `nodeSqliteFileReader`）。

给了 `location` 却没给这两个端口 = 装配缺陷，**装配期就抛**：「静默不落盘」会让数据看起来
写进去了、重启就消失。

## pg 为什么是动态 import

`backend/drivers/index.ts` 要能被**任何运行时**加载：它自己的入口同时导出 sql.js 驱动，
而只交付 SQLite 的宿主（单机包、契约测试）不该因为一句顶层 import 就被迫装上 `pg`。
静态 `import { Pool } from 'pg'` 会让这类加载在模块求值期就要 Node 内置模块，实测（okm252，`bun build --target=browser`）：

```
error: Browser build cannot require() Node.js builtin: "util/types"
    at pg/lib/utils.js
error: Browser build cannot require() Node.js builtin: "dns"
error: Browser build cannot require() Node.js builtin: "tls"
```

所以走变量说明符的 `import('pg')`：浏览器形态永远求值不到那一支，TypeScript 也不会去解析
`pg` 的类型（本包不装 `@types/pg`）。

## 验证

```bash
cd studio/packages/common/platform-db
bun x tsc --noEmit -p tsconfig.json
bun test tests                                             # 16 pass / 6 skip
TS_PG_URL=postgresql://tst:tst@127.0.0.1:55432/wt_grm_db_test bun run test:pg   # 22 pass
```

PG 那组默认跳过（Mac / CI / 嵌入式交付都要能 `bun test` 通过）。

## 维护规则

1. **不要在 `backend/` 里加 `node:*` 静态 import**，也不要 import ORM。需要新能力就加一个
   注入端口（照 `SqliteFileWriter` 的样子），由装配处回答「谁提供它」。
2. **不要复活 `Db` 服务 / `DB_CONNECTION` / 实体注册表**。库访问端口的 token 是
   `GRM_DB`；本包再提供第二个同义 token 只会让「注入到哪一个」变成猜谜。
3. 方言差异只允许出现在这两个文件里：`connection-postgres.ts` / `connection-sqljs.ts`。
   业务侧写 `?` 占位符，转换由 `@zjarlin/system-database` 的 `sqlForDialect()` 做。
4. `close()` 只能关**自己建的** sql.js 句柄。调用方交进来的（`sqlJsDatabase`）归调用方 ——
   浏览器要 `export()` 存 IndexedDB，`grm-db` 也要复用它。
5. 新增方言先想清楚「`json` 列怎么表达」与「`returning` 支持面」，不要悄悄回落到
   sqlite 分支。`sqlite3`（要 gyp 编译）与 `better-sqlite3`（Bun 下 panic）已被实测否掉。
