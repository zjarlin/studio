# 合并历史与表结构内省（实测来源）

> 从包根 `AGENTS.md` 迁出：2026-12-06 合并的两个旧包、`save` 一族的完整出口表、
> `introspect.ts` 的四条实测判断与注册期后果。

本包原先是三个包，合并之后**只剩一个**：

| 旧包 | 搬到这里 | 为什么 |
| --- | --- | --- |
| `@zjarlin/platform-db`（`shared/index.ts`） | `backend/vocabulary.ts`（`./shared` 出口） | 那个包的另一半（连接原语 + 驱动表）已由本包与 `system-database` 各自吃掉，只剩 190 行纯函数还有消费者 |
| `@zjarlin/ts-grm-ext`（`backend/{index,save,meta}.ts`） | `backend/save/{index,one,plan}.ts` | 它只用本包的 `Db` / `DbStrategy` / `placeholderOf`；分居两包时「按模型写」有两套元数据反查（`saveModel` 与 `writes()`），改一处不知道另一处 |

### 合并后 `save` 一族的入口

| 导出 | 说明 |
| --- | --- |
| `save(db, input, obj, options?)` | 单条写。`options.root` 缺省 `UPSERT`；给了 `options.view` 就回读并带 `data` |
| `save(db, input, objs, options?)` | 批量写。逐条**串行**，`$total` 是求和 |
| `saveOnSession(db, session)` | 事务内的 `save`。**必须**用它，不能 `db.transaction(() => save(db, …))` |
| `saveModel(db, model, obj, options?)` | 按模型写。语义与 `save` 相同，计划从 `Entity` 元数据推 |
| `saveModelOnSession(db, session)` | 事务内的 `saveModel` |
| `saveNamed(db, modelName, obj, options?)` | 按模型名写（手里只有名字时用） |
| `saveNamedOnSession(db, session)` | 事务内的 `saveNamed`；一次事务里同名多次调用只反查一次元数据 |
| `planOf` / `planOfModel` | 从 Input / 模型读出写入计划（诊断与测试用） |
| `saveOne` / `saveOneWithPlan` | 一条记录的分派核心；`save` 的批量只是循环它 |

上游 `@ts-grm/sql` 的 `SqlClient.save()` 至今仍是 `throw new Error("UnsupportedOperation")`
（`tests/save/upstream-save.test.ts` 是这条的到期闹钟）。它落地后：

- `save/one.ts` 退化成一次转交，**调用点一处不动**（签名逐字同形）；
- `saveModel` / `saveNamed` 继续存在 —— 上游只收 `dto.input(...)` 的产物，
  按模型 / 按名字的入口没有对应物；退场配方钉在 `tests/save/upstream-handoff.test.ts`。

## 表结构内省：`introspect.ts`（方言分支只此一处）

`tableNamesOf()` / `tableColumnsOf()` / `tableSchemaOf()` / `tableSchemasOf()` 回答「库里有什么表、
一张表长什么样」。两个消费者：契约驱动 CRUD（`system-contract-crud` 的 18 个基址）与运行期 CRUD 的
**零代码登记**（`system-runtime-crud` 的 `/tables` 与 `/registration/draft`）。

**要一次拿全库就用 `tableSchemasOf()`，不要自己 `for (name of tableNamesOf()) tableSchemaOf()`。**
2026-12-04 实测：逐表在本机 151 张表约 60ms，验收库在另一台机器上时每条往返 ~26ms，
158 张表 **4.1–4.3s** —— 而那是「点登记资源」的第一个页面。PG 侧它是一条
`information_schema.columns` 再分组，SQLite 侧仍逐表（进程内 `pragma`，没有往返）。
`tests/introspect.test.ts` 两个方言各有一条「批量 ≡ 逐表」逐表 `toEqual`：
**加字段（例如新的 `referencedTable` 那种）时两条路径共用 `POSTGRES_COLUMN_FIELDS`，
不要各写一份 `select` 列表** —— 漏一列的后果是「清单说库里没这张表」，
2026-12-04 真的发生过（`cea91772`：批量路径没有 `select c.table_name`，158 张表全部 0 列、
草案全部 `table-missing`），而 HTTP 全是 200，页面照样能开。

**不要再在功能包里写第二份内省。** 2026-12 之前它只存在 `system-contract-crud`，两处各写一份的
代价不是「多几个文件」：`information_schema` 与 `pragma` 的类型词表不同，两份归一化迟早分叉，
症状是「同一张表在契约读侧与运行期 CRUD 上类型不同」。

四条判断，每条都有实测来源（`tests/introspect.test.ts` 双方言各跑一遍）：

| 判断 | 为什么 |
| --- | --- |
| `generated` 认 identity / `nextval(` / SQLite 的 rowid 别名 | 它是登记里 `storage.create` 的唯一正确来源 |
| `generatedAlways` 单独一位（只有 PG 能真） | `GENERATED ALWAYS` 显式提交值报 `428C9`（SQLSTATE **42** 类，不是 23 类）→ `classifyDbWriteFailureOf()` 判 `rejected` → 500。这一位让「必然失败」能在登记期就说 |
| SQLite 判库生成**不看** `AUTOINCREMENT` | 按 DDL 出现 `AUTOINCREMENT` 判会**整张表**的列都变 `generated: true`（`label` / `note` 也是），登记草案把每列写成 `create: false`，整表只读。判据只能是「单列主键 + 声明类型是 INTEGER」 |
| SQLite 的主键列 `nullable` 恒 false | `pragma table_info` 对 `INTEGER PRIMARY KEY` 报 `notnull = 0`（给 NULL 会被替换成新号），但那一列**永远读不出 NULL**。照抄会让同一张表在 SQLite 与 PG 上生成两份不同的草案 |

`storageTypeOf()` 返回 `undefined` = 运行期 CRUD 表达不了这一列（`bytea` / 数组 / 自定义 enum）。
**不要猜一个 `string`**：猜错的症状是「写进去了、读出来是 `[object Object]`」，而登记人没有任何
线索知道该怪哪一层。

本文件里的裸 SQL 不违背「业务代码零裸 SQL」：内省语句没有可移植写法（`pragma` 不是 SQL 标准，
PG 也没有 `pragma`），而这里没有业务。
