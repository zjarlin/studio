# @zjarlin/ts-grm-ext

**临时垫片**：给「还是 TypeORM 形状」的调用点一个可执行的落点。它本身不含 ORM，
只把属性名翻成列名、把命名参数翻成当前方言的占位符，真正的执行仍落到 `@zjarlin/grm-db`
的 `Db`（`connection()` / `transaction()`）上 —— 没有第二套连接层，也没有第二份写实现。

## 为什么它还在

迁移方向早已定了：读走 `grm-db` 的 `queries()`，写走 `save/*`。但那两套端口的形状与
TypeORM 的 `QueryBuilder` 不同，一次性改动是 200 多处调用点、每处都要重新推读写意图。
垫片把「换 ORM」与「改写调用点」拆成两次独立风险：本轮只验证前者（SQL 生成对不对、
两种方言都过、事务语义不变），后者按模块慢慢做。

对应地，**新写的读写不要 import 本包**，直接用 `grm-db` 的端口。

## 它补的是什么

| 垫片 | 承接的 TypeORM 用法 |
| --- | --- |
| `repoOf(manager, Entity)` | `manager.getRepository(Entity)`，`.insert()` / `.update(criteria, patch)` / `.delete()` / `.createQueryBuilder()` |
| `legacyDbOf(db)` | 功能包签名上的 `Pick<DbConnection, 'manager' \| 'dialect'>` |
| `In([...])` / `affectedOf(result)` | `In()` 参数展开、`UpdateResult.affected` 可能是 `null` |
| `readRows` / `countRows` / `applyOrder` / `andCondition` | `getMany()` / `getCount()` / 拼 `ORDER BY` 与 `WHERE` 片段 |

`entity.ts` / `sql.ts` 是这层的判据核心：**只翻登记过的属性名**，未登记的原样保留
（宁可漏翻，不改错）；字符串字面量、`::type`、列注释里的 `alias.prop` 一个字符都不动。

## 退役条件

写在 [`backend/index.ts`](./backend/index.ts) 文件头，三条都满足时整包删除：

1. `ts-grm` 的 `save` 一族落地（上游 `@ts-grm/sql` 的 `save()` 目前仍 `throw`）；
2. 调用点全部改成 `db.queries()` / `db.writes()` / `db.save*()` 的形状；
3. `grep -r "ts-grm-ext" packages` 只剩本目录。

第 1 条在本仓已经满足（`grm-db/backend/save/*` 由本仓自己提供，不依赖上游 `save()`），
所以剩下的全部工作量都在第 2 条。

## 最小验证

```bash
cd studio/packages/common/infra-backend/ts-grm-ext
bun test tests          # 33 例：参数渲染、方言占位符、属性名翻译、事务绑定
bun x tsc --noEmit -p tsconfig.json
```

`tests/_fake.ts` 是内存版 `LegacyDbPorts`，不需要真实库；涉及 PostgreSQL 真实行为
（类型转换、`RETURNING`、并发锁）的那部分随功能包的集成用例在 182 TeamCity 跑。
