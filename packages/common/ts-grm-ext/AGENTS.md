# ts-grm-ext Agent 使用指南

`@zjarlin/ts-grm-ext` 是 `ts-grm` 的**过渡写侧**。维护与使用它之前先读这一页，
否则很容易做出「和上游签名不一致」或「在本层猜关联语义」这两类改动。

## 适用场景与职责边界

**用**：需要在 `@ts-grm/sql` 的 `save()` 落地前写库（INSERT / UPSERT / UPDATE / 批量 / 写后回读）。

**不用**：读（用 `@zjarlin/grm-db` 的 `db.reads(view)`）、事务边界（用 `db.transaction`）、
关联级联（本层不支持，见下）、DDL（用 `ts-grm-migrate`）。

职责边界，三条：

1. **只做标量列**。`planOf()` 对嵌入属性抛错、对关联字段跳过。
2. **不猜语义**。`UPSERT` 一律「查一次 + 写一次」；不做 `on conflict`（原因见 README）。
3. **不复制上游的判定表**。标识符引号一律问驱动（`DbConnection.strategy`），
   手写 `RESERVED` 集合已经证明会与驱动分叉（108 个词差 40 个）。

## 真实依赖入口

- 公共入口：`package.json` 的 `exports` —— `.` 与 `./backend` 都指向 `backend/index.ts`。
- 运行期依赖：`@ts-grm/core`（0.0.13）、`@zjarlin/grm-db`（workspace）。
- 消费一律写包名：`import { save } from '@zjarlin/ts-grm-ext'`。
  不要写 `../../../ts-grm-ext/backend/index.ts` 这类跨包相对路径。

## 公共 API

| 导出 | 说明 |
| --- | --- |
| `save(db, input, obj, options?)` | 单条写。`options.root` 缺省 `UPSERT`；`options.view` 给了就回读并带 `data` |
| `save(db, input, objs, options?)` | 批量写。逐条**串行**，`$total` 是求和 |
| `saveOnSession(db, session)` | 事务内的 `save`。必须用这个，不能用 `db.transaction(() => save(db, …))` |
| `saveModel(db, model, obj, options?)` | 按**模型**写。语义与 `save` 逐条相同，只是计划从 `Entity` 元数据推 |
| `saveModelOnSession(db, session)` | 事务内的 `saveModel` |
| `saveNamed(db, modelName, obj, options?)` | 按**模型名**写（`db.modelNamed()` 解析后转 `saveModel`）。功能包手里只有名字时用它 |
| `saveNamedOnSession(db, session)` | 事务内的 `saveNamed`；**按名字缓存计划**，一次事务里同名多次调用只反查一次元数据 |
| `planOf(input, strategy)` | 从 `dto.input` 产物读出写入计划（列名 / 主键 / 可空位）。诊断与测试用 |
| `planOfModel(model, strategy)` | 从模型元数据读出同一份计划（键名恒等于属性名） |
| `saveOne(executor, input, obj, mode)` | 一条记录的分派核心。`save` 的批量只是循环它 |
| `saveOneWithPlan(executor, plan, obj, mode)` | 同上，但计划已经算好。两条入口共用它 |

## 加一条入口的步骤

要新增「按 X 写库」的入口（已有：Input DTO / 模型 / 模型名），只做三件事：

1. **先判断它是不是「只换了模型的来源」**。`saveNamed` 就是这样加进来的：它没有新的
   计划来源（`planOfModel` 照用），只是把「名字 → 模型」这一步放进包里，于是调用点
   从 `saveModelOnSession(db, s)(db.modelNamed(M), …)` 缩成 `saveNamedOnSession(db, s)(M, …)`。
   这一层进 `backend/index.ts`，**不要**进 `backend/meta.ts`。
2. 真有新的计划来源（比如「按描述符」）时，在 `backend/meta.ts` 加 `planOfX(...)`，
   **复用 `planOfFields()`** —— 跳过关联 / 公式 / 嵌入、去重、主键必填这三条判据只有
   一份实现，各写一份必然漂移。然后在 `backend/index.ts` 的入口里调 `runModel()`
   （它内含 `assertKnownKeys()` + `runWith()`）。**不要**另写一条写流水线：
   `saveOneWithPlan()` 已经把六种模式 + 部分列 + 双 cast 主键封好了，绕开它等于把那些
   语义重写一遍。
3. 在 `tests/` 加**对拍**用例：同一份数据分别走新旧入口，断言落在库里那一行上。
   各写一份期望值不算对拍 —— 两处抄错成同一个错值时，两边都会绿。
   （`tests/save-named.test.ts` 就是这么钉 `saveNamed` 的：先按名写、再按模型写。）

## 加一个 root 模式的步骤

1. 在 `backend/save.ts` 的 `RootSaveMode` 加字面量（值必须与上游逐字相同）。
2. 在 `saveOne()` 的 `switch` 加分支。**不要**加 `default` —— 靠 `noFallthroughCasesInSwitch`
   与穷尽性让「加了模式却忘了实现」变成编译错误。
3. 在 `tests/save.test.ts` 的 `expectAllModes()` 加用例，并让它**两种方言都跑**
   （那个函数由两个 `describe` 各调一次）。
4. 在 `README.md` 的模式表加一行。

## 配置与运行依赖

- 测试连真 PostgreSQL：`127.0.0.1:55432`，`tst/tst`，库 `wt_grm_save_test`。
  库要先建：`docker exec pg-tst-252 psql -U tst -d postgres -c "create database wt_grm_save_test"`。
- `sql.js` 只用内存库，不需要外部服务。
- 跑法：`export PATH="/tmp/bun142/bun-linux-x64:$PATH" && bun test tests`（本机 bun 在 `/tmp/bun142`）。
- 类型检查：`bun x tsc --noEmit -p tsconfig.json`。

## 生命周期与错误语义

- `save` 是**无状态函数**，不注册任何东西，不持有连接。连接归 `Db`，事务归 `db.transaction()`。
- 抛错分三类，调用方要分开处理：
  - **参数错误**（`UPSERT 缺主键` / `UPDATE 缺主键` / `没有属性 "x"`）：调用点写错了，不该重试。
  - **库约束错误**（主键冲突、NOT NULL、外键）：由 `@zjarlin/grm-db` 的
    `classifyDatabaseError()` 在事务边界翻译，`save` 自己不翻译。
  - **元数据错误**（`mapper 缺失` / `嵌入属性` / `属性出现两次`）：模型声明有问题，装配期就炸。

## 已知偏离（不是待办，是定稿口径）

- **`save` 的第一位是 `Db` 而不是 `SqlClient`**。上游的 `save` 是 `SqlClient` 的方法，
  而客户端是内部类 `SqlClientImpl`，改不了。上游实现落地后，`save` 的函数体缩成
  `db.client().save(input, obj, options)` 一行，调用点不动。
- **不支持 `associated` / `dissociation`**。这两个位是关联语义的开关，本仓的表没有
  relation 声明（关联表按普通表读写），所以没实现，也不假装接受。
- **`planOf` 读的是上游的公开面**（`Input.mapper`、`DtoMapper.entity`、`DtoMapper.fields`、
  `EntityProp.toStorage`），不是私有字段。上游若改这几处，`bun x tsc` 会先红。

## 反模式（会静默出错，不要写）

- ❌ `db.transaction(() => save(db, …))` —— `save` 会自己再取一条池连接，事务白开。
  用 `saveOnSession`。
- ❌ 手写 `RESERVED` 关键字表去引号 —— 已证明与驱动差 40/108。
- ❌ 在 `save` 里判断方言（`if (driver === 'postgres')`）—— 占位符与引号都由
  `DbConnection` 给出，一处判断就会让另一个方言失效。
- ❌ 把 `undefined` 当成 `null` 写进库 —— 那是「清空这一列」，不是「不动这一列」。
