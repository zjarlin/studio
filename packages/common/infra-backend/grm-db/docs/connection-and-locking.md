# 连接所有权、命名覆盖与跨进程锁（实测来源）

> 从包根 `AGENTS.md` 迁出（包根原文搬来，相对链接已按新位置改写）。包根只留一句判据与这里的指针，因为
> `studio/AGENTS.md` + 包级文件共用 32768 字节项目指令预算。

## 连接所有权：`useConnection()` 是**借入**

`Db.useConnection(connection)` 把调用方开好的连接登记进来，但**不接管所有权**：
`ctx.effect` 的 disposer 与 `invalidate()` 都跳过借入的连接，只有驱动自己 `connect()`
出来的那条才会被关。

这不是猜的，是生产启动次序逼出来的：`migrate → connect → prepare → listen`。
`prepare`（管理员口令门禁）临时装一个 `Db`、跑完 `dispose()`，之后 `listen` 阶段的
`createApp()` 要用**同一条**连接。借入的连接被关掉时，第一条业务查询报
`Cannot use a pool after calling end on the pool` —— 症状与「门禁跑过」看着毫无关系。

## `withNaming()`：命名覆盖必须跟着连接走

借来的连接是调用方建的，`config.options.naming` 的覆盖（例如
`SystemConfig.key → config_key`）不在它身上；直接用会让生成的 SQL 退回默认规则。
实测症状：`/infra/config/page` 500，`no such column: tb_1_.key`（真表列名 `config_key`）。

所以 `DbConnection.withNaming?(overrides)` 是**同一份连接资源上的另一个标识符视图**
（`close()` 是空操作），`Db.useConnection()` 按 `config.options.naming` 套一层再登记。
新增驱动必须实现它；没实现时 `Db` 抛装配错误而不是静默退回默认命名 —— 后者会让例外列
在「某个部署形态下」才出错。

`NamingOverrides.tables` / `.columns` 是 `| undefined`（`exactOptionalPropertyTypes`
下 zod 的校验结果传不进去）。

## `Config.options` 必须声明驱动会读的每一个键

zod 的 `.object()` 默认**剥掉**未声明的键。所以漏声明 `location` / `persistWriter` /
`fileReader` / `databaseBytes` / `sqlJs` 的后果不是类型报错，而是「宿主传了，
驱动看到 `undefined`」—— 落盘变空操作，重启数据全没。新增连接参数时先改
`Config.options`，再改驱动。

## `sql.js@1.16.0` 抛的错误没有 `code`

上游那版的 `handleError` 只做 `throw Error(message)`，`f.code = F[p]` 是 1.17 才加的。
因此 `backend/errors.ts` 的写失败分类里：

- **码分支**在 1.16 上永远走不到；
- **文案分支**（`/UNIQUE constraint failed/i` 之类）是 1.16 上的唯一路径。

两者都保留：码更精确，文案兜住别的 SQLite 实现。用例断言要断**分类结果 + 文案**，
不要去断 `code` —— 那是在断上游版本，换机就红。

## `tryLock`：跨进程互斥是**连接**的能力，不是注入进来的服务

`DbConnection.tryLock?<T>(key, block): Promise<T | null>` 与 `Db.tryLock(key, block, driver?)`
是这条能力的唯一入口。签名与 Kotlin `DatabaseLock.tryExecute` 的 `T?` 同形：

- **`null` 表示没拿到锁**，所以 `0` / `''` / `false` 都是合法结果。
  写成 `if (!result)` 的调用方会把「拿到锁但结果是 0」误判成落选。
- **不等待**。等待会把一次并发变成长事务排队，而这类锁的用途（整表同步、采集选主）
  本来就该「要么我跑、要么你跑」。
- 驱动没实现时 `Db.tryLock` **抛错**，不静默放行 —— 静默放行的后果是多实例下
  同一个任务跑两遍，而重复落库不可逆、排查时只能靠对数。

两种方言的实现要点（都是踩过的）：

| 方言 | 必须 | 否则 |
| --- | --- | --- |
| PostgreSQL | 取**专属会话**（`pool.connect()`）再 `pg_try_advisory_lock`，`finally` 里 unlock + `release()` | ① 在 `transaction()` 里另发语句：锁留在**归还池**的连接上，第一次成功、之后永久拿不到；② 少 `release()`：第 `max+1` 次挂到 `connectionTimeoutMillis` |
| sql.js | 键集合按**库句柄**分（`WeakMap<SqlJsDatabase, Set<string>>`） | 按连接对象分会允许 `withNaming()` 造出的第二个视图同时进同一把锁 |

用例在 `tests/lock.test.ts`（8 条）：PG 那半条用两条**独立** `Db`（各自一个池）= 两个实例，
是真跨进程证据；sql.js 那半条只写「同库的两个视图」，**不要**当成跨进程证据 ——
把它伪装成跨进程证明会让下一个人以为「桌面交付也有跨实例保护」。

想加「长期当选」的语义（`while (isActive) { … }` 那种）不要在这里加循环：
用 `@zjarlin/iot-assembly-ui/backend/worker` 的 `LeaderLoop`，它把
「持锁跑完 block」翻译成「当选 → setup → run → 退位重试」。

