# 验证与证据边界（逐用例台账）

> 从包根 `AGENTS.md` 迁出。

[tests/canonical.test.ts](../tests/canonical.test.ts) 覆盖数值边界；[tests/database-runtime.test.ts](../tests/database-runtime.test.ts) 在**真 sql.js 库**上断「库里留下了什么 + 返回了什么 + 抛了哪类错误」（权限、租户、递归 metadata 清洗与列类型词表归一、写接口最小返回、分页与查询操作符、精确计数、损坏登记隔离、字段白名单、只读字段忽略、错误映射、方言校验、动态实体增摘）；[tests/dialect-parity.test.ts](../tests/dialect-parity.test.ts) 是双方言对拍，只在给了 `TS_PG_URL` 时跑 PostgreSQL 一侧。

假连接、以及「只跑 sql.js」，都不能证明另一个方言的语义一致。要断言跨方言一致就放进对拍文件；
方言专属的事实（sql.js 的 `numeric` 只有 double 精度、`COUNT(*)` 的类型）留在 `database-runtime.test.ts`。

需要 Bun 与 workspace 依赖；没有这两样时不能执行测试或构建，在 182 已安装 workspace 依赖的环境以本包目录为工作目录执行：

```bash
bun run typecheck
bun run test
```

交付时记录实际环境、命令和结果。两方言的 SQL 执行与事务回滚已由 `dialect-parity` 覆盖；
**未覆盖**的是 sql.js 的文件持久化（`close()` 后重开）与 sql.js 的 decimal 存储精度
（后者是驱动的 double 限制，不是本包可选的事）。未执行时明确标记未验收。
