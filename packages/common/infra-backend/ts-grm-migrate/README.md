# @zjarlin/ts-grm-migrate

**增量迁移规划器**：读真库 + 比 ts-grm 模型，算出差异，产出 Flyway 命名的增量 SQL。

只做「算」：不记账、不执行、不新增历史表。执行与记账归 `@zjarlin/system-database`。

```bash
cd backend-ts
bun run db:plan                              # 报差异，不落盘
bun run db:plan --write --why "为什么"        # 写一份迁移文件
bun run db:plan --prune old_table             # 删一张模型外的表（默认一张都不删）
bun run db:plan --exclude 'legacy_*'           # 这批表迁移一律不管（glob / 全名，可重复）
```

使用与维护指南见 [AGENTS.md](AGENTS.md)。

## 为什么不是上游 `ts-grm-migrate`

上游的 `dev` / `deploy` 自带一套执行与记账（`_migrations` 表、自己的锁与事务边界）。
本仓已经在跑 `@zjarlin/system-database` 的 Flyway 兼容引擎（`flyway_schema_history`，
425 条历史在线上）。再造第二套就变成「同一个库两本账」—— 出问题时先要判断哪本准。

所以本包只补上游缺的那一半：**算**。产出写成 `V<版本>__<描述>.sql` 落进
`backend-ts/migrations/host/postgres/`，由既有的 `bundle-migrations` 收集、
`system-database` 执行。

## 管道

```
模型 ──adapter──▶ 目标 Schema ─┐
                                ├─ differ ─▶ Diff ──ddl──▶ 增量 SQL
数据库 ──introspect──▶ 现状 Schema ─┘
```

## 两个「纯数据」入口

除了「读库比模型」，本包还提供两个不连库、不需要模型的入口：

| 入口 | 输入 | 用途 |
| --- | --- | --- |
| `genDDL(tables)` | 表元数据（列名 + **DDL 里的类型原文** + 索引/唯一约束） | 手写迁移的起点、跨 ORM 搬迁、与手写 `model()` 的逐字对拍 |
| `descriptorsToSchema(...)` | 本仓实体层的描述符（6 个类型词） | 补 ts-grm 建不出模型的复合主键表（7 张） |

```ts
import { genDDL } from '@zjarlin/ts-grm-migrate/backend'

const statements = genDDL([{
  name: 'parity_book',
  columns: [
    { name: 'id', type: 'bigint', primary: true },
    { name: 'name', type: 'text' },
    { name: 'price', type: 'numeric(10, 2)' },
    { name: 'on_sale', type: 'boolean', nullable: true },
  ],
}])
```

类型**原样透传**，不做翻译：判据是「与手写 `model()` 的 DDL 逐字相同」，而
`PostgresDriver.typeName()` 的输出就是原始类型串。再在中立类型上做一层映射等于
造第二张类型表，两张表迟早不一致 —— 症状是「元数据出的 DDL 与模型出的 DDL 差一个类型」。

## 与上游的语义差异

见 [AGENTS.md 的对照表](AGENTS.md#与上游-ts-grm-migrate-的差异fork-的全部理由)。
八处偏离（受管范围、受管约束种类、破坏性三态、结构性表、描述符补目标态、
类型可表达性分级、列默认值不默认管理、**模型外的表默认不删**），
加一处**移植**（`excludeTables` 黑名单，见同节的「移植并改了两处形态」）。
每一处都对应真库实测踩到的缺陷。

## `--exclude` 与 `--prune` 是相反的两件事

| 开关 | 意图 | 结果 |
| --- | --- | --- |
| `--exclude 'legacy_*'` | 「这次迁移别碰它」 | 不建、不比、不删，且**连列都不读** |
| `--prune legacy_old` | 「这次就要删它」 | 产出一条 `drop table` |

同一个表名同时出现在两边直接报错（那不是「取谁赢」的问题，是配置漏删了一行）。
命中的表会逐张打出来 —— **拼错的 glob 因此有症状**（「⚠️ 一张表都没命中」），
而不是与「没配」完全一样。

## 模型外的表默认不删

本仓库 151 张表、模型只声明 59 张，其余 92 张归历史迁移链。所以「模型里没有」
不等于「该删」：它们进 `result.ignored`（受保护，既不 drop 也不 alter）。
要删必须逐张 `--prune` 点名 —— 没有「全删」开关，也没有前缀匹配
（理由与实测见 [AGENTS.md](AGENTS.md#模型外的表默认不删prunetables---prune)）。

运行期动态表（runtime crud）不适用这条：它们的表名来自
`runtime_resource.definition.table`，是管理员在低代码界面上手填的任意标识符，
由低代码自己建、自己删。**不要给它们建 ts-grm 模型，也不要用 `--prune` 清它们。**

## 只支持 PostgreSQL

上游那套 SQLite 实现（introspector 351 行 + DDL 169 行）在本仓没有调用方，
而且主路径走不通（catalog 读取没接上、重建表直接抛错），已删除。
SQLite 侧的 schema 变更直接写迁移 SQL。理由见 `backend/dialect.ts` 的文件头。

## 许可

`backend/` 的 introspector / differ / DDL 生成器改写自
[guico52/ts-grm-migrate](https://github.com/guico52/ts-grm-migrate)（Apache-2.0）。
改写部分同样以 Apache-2.0 发布。上游原文与逐条改动说明留在此处，不新建公告文件：
本仓目前没有 `THIRD_PARTY_NOTICES.md`，凭空引用一个不存在的路径会让下游核对许可时扑空。
上游源码的出处与 sha 见各文件头的 `@see` 注释。
