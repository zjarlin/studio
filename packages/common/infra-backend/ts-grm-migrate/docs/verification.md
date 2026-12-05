# 验证命令与测试位置

> 从包根 `AGENTS.md` 迁出。

```bash
cd studio/packages/common/infra-backend/ts-grm-migrate
bun x tsc --noEmit -p tsconfig.json   # 类型检查
bun test tests                         # 119 条用例；其中 9 条连真库（连不上自动 skip）
```

真库端到端（需要 `pg-tst-252`，`127.0.0.1:55432`）：

```bash
cd backend-ts
# 空库验收：先用完整迁移链建一个干净库
DB_DIALECT=postgres DATABASE_URL=postgresql://tst:tst@127.0.0.1:55432/<fresh_db> bun src/cli.ts migrate
# 规划：干净库上安全增量应当为空
DB_DIALECT=postgres DATABASE_URL=postgresql://tst:tst@127.0.0.1:55432/<fresh_db> bun run db:plan
```

## 测试位置

`tests/*.test.ts`，不与源码同目录（`feature-package-check` 第十五条会拦）：

- `planner.test.ts` —— 受管范围、破坏性三态、Flyway 产出
- `scope-leak.test.ts` —— 全名/前缀泄漏、约束种类、结构性表（**全部来自真库实测**）
- `prune.test.ts` —— 强制删除开关：默认不删、点名才删、与受管范围重叠即拒、
  `readScope` 必须覆盖待删表（**形状取自真库的 151 表 / 92 张模型外表**）
- `types.test.ts` —— `compareTypes()` 的偏序表
- `descriptors.test.ts` —— 复合主键表的描述符投影
- `metadata.test.ts` —— `genDDL(tableMetadata)` 与手写 `model()` 的**逐字 DDL 对拍**
- `table-filter.test.ts` —— `globToRegExp()` / `createTableMatcher()`（上游 alpha.8 的语义）
- `exclude-tables.test.ts` —— `excludeTables` 在 planner 侧的判定（假 introspector）
- `exclude-tables.pg.test.ts` —— 同上但**连真库**：验下推真的落在 SQL 上、两个方向的外键边、
  空名单的方向陷阱、以及「范围外表不算边界」（`TS_PG_URL`，默认本机 `pg-tst-252`）
