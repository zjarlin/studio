# 与上游 `ts-grm-migrate` 的差异（fork 的全部理由）

> 从包根 `AGENTS.md` 迁出。

`backend/` 的 introspector / differ / DDL 生成器来自
[guico52/ts-grm-migrate](https://github.com/guico52/ts-grm-migrate)（Apache-2.0，逐文件的出处见各文件头 `@see`），
本仓改的是**语义**。八处差异，每一处都对应真库实测踩到的缺陷；
第 9 项（`excludeTables`）是**移植上游**而不是偏离，记在下面单独一节：

| # | 差异 | 落点 | 不加会怎样 |
| --- | --- | --- | --- |
| 1 | 受管范围：全名 + 前缀**两个字段** | `planner.ts` 的 `ManagedScope` | 模型 59 张 / 库 150 张，91 张历史表被判 DROP；且本仓有 `iot_device` 与 `iot_device_data` 互为前缀，全名走 `startsWith` 会误删 8 张 |
| 2 | 受管**约束种类** | `schema/model.ts` 的 `managedConstraintKinds` | ts-grm 模型只能表达主键，库里的 16 个外键 / 4 个唯一 / 13 个 CHECK 全被判「模型要求删除」 |
| 3 | 破坏性三态 `reject`/`omit`/`allow` | `planner.ts` 的 `destructive` | 布尔只有「全要」「全不要」，而实际状态是「安全增量与待裁决缺口同时存在」 |
| 4 | 结构性表只比列 | `planner.ts` 的 `structuralTables` | 分区表（`iot_aggregate_telemetry`）会被当普通表重建，或生成 CREATE TABLE |
| 5 | 描述符补目标态 | `schema/descriptors.ts` | 7 张复合主键表建不出模型（`model()` 只收一个 idKey），被判成「库多出 7 张表」 |
| 6 | 类型可表达性分级 | `schema/types.ts` 的 `compareTypes()` | 模型只有 6 个类型词，库里 `timestamp`/`jsonb`/`uuid` 被压扁成 `varchar`，上游会一律 alter |
| 7 | 列默认值不默认管理 | `schema/adapter.ts` 的 `columnDefaultsManaged` | 「模型没写 default」= 「删掉库里 default」，实测 30 余条 `drop default` |
| 8 | 模型外的表默认不删，删需逐张点名 | `planner.ts` 的 `pruneTables` | 上游「模型里没有 = 该删」，在 151 表 / 59 模型的库上一次删 92 张历史表 |

### `excludeTables`（上游 alpha.8 的能力，本包移植并改了两处形态）

| | 上游 alpha.8 | 本包 |
| --- | --- | --- |
| glob 匹配器 | 依赖 `picomatch` | 自带 `table-filter.ts` 的 `globToRegExp()`（60 行，不加运行时依赖；本仓全仓共用一份根 `bun.lock`）。**差异**：`{a,b}` 花括号按字面量，上游是展开 |
| 排除项落地 | 四条 catalog 查询**全读**后在内存里 `filter` | **两阶段读取**：先只读表名 → 筛 → 带最终名单读列/约束/索引（与本包 `tables` 下推同一个理由：范围外的表连列都不该读） |
| 跨边界外键 | `_diffAgainstDatabase()` 里**无条件抛** | 只在「这条边真的被本次变更碰到」时抛（`compare()` 承诺永不抛错，它是 `--json` 与漂移门禁的入口） |
| 越界判据 | 两个循环，一处按 `referencedTable` 查 | 一处判完：边的**任一端**出现在 `changes` 里就拦（`CREATE_TABLE` 除外） |
| 命中诊断 | 无 | `onExcludedTable` 回调 → 并进 `ignored` → CLI 打印；**拼错的 glob 会提示「一张都没命中」** |

### 两条只有真库才显形的缺陷（都已有回归用例）

1. **`onExcludedReference` 的方向**。上游的 `createCatalogTableFilter()` 判定的是
   **外键持有方**（`includeTable(row.table_name, row.referenced_table)`），所以回调语义是
   「**被排除的表**指向谁」。本包第一版写成了「受管表指向被排除表」，方向反了 ——
   后果不是崩溃，而是**真正危险的那条边没人管**。现在两个方向都报
   （见 `IntrospectionOptions.onExcludedReference` 的对照表）。

2. **边界是「显式点名」，不是「不在读取范围里」**。本仓有两层范围：构造器的
   `tables`（61 张，模型管）+ 调用的 `excludeTables`。另外 92 张归历史迁移链，
   从未进过读取结果。把它们当边界时，真库有 6 条「范围外表 → 受管表」的边，
   于是**任何一次带 `--exclude` 的规划都必然抛错**（实测：
   `--exclude iot_device` 报 `iot_collection_state -> iot_driver_binding`）。
   `exclude-tables.pg.test.ts` 有一条专门守它。

另外两处是上游 bug（已在本包修好，注释里有实测记录）：

- `toPhysicalName()` 剥引号后未折叠大小写 → `"KEY"` 得到大写 `KEY`，而库里是 `key`。
- `autoIncrement` 进了 `changed` 判定但 PG 表达不了 → 产出空 ALTER 并让整次规划抛错。
