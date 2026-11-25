# @zjarlin/ts-grm-ext

`ts-grm` 的**过渡扩展**：在 `@ts-grm/sql` 的 `SqlClient.save()` 落地前，提供一个签名同形、
语义按上游 `SaveOptions` 分派的 `save`。上游实现可用之后，整个包退化为一次转交，
调用点一行不改。

## 为什么需要它

`@ts-grm/sql@0.0.13`（也验过 `0.0.14`）的 `save()` 实现是：

```js
async save(_input, _data, _options) { throw new Error("UnsupportedOperation") }
```

上游只给了**类型签名**，实现留给后续版本。读侧（`findMany` / `findPage` / `findRange`）
是完整的，写侧没有。而本仓一半的端点在写库，不能等上游。

两条都不可取的做法：

- **自己另造一套写接口**（比如 `insertRow(table, values)`）：上游落地时要逐处改调用形状。
- **给 `SqlClient` 实例打补丁**：`db.transaction()` 会派生**新的**客户端，
  补丁对它不生效；而且上游实现一落地，补丁就变成「覆盖了正确实现」。

所以这里选第三条：**签名逐字对齐上游**，实现放在一个显式入口上。

## 用法

```ts
import { dto } from '@ts-grm/core'
import { save } from '@zjarlin/ts-grm-ext'

const input = dto.input(SystemPost, (c) => [c.id, c.code, c.name, c.status])

await save(db, input, { id: '4', code: 'user', status: 0 })                  // UPSERT（缺省）
await save(db, input, [{ code: 'a', status: 1 }], { root: 'INSERT' })        // 批量
await save(db, input, row, { root: 'UPDATE' })                               // 无条件 UPDATE
await save(db, input, row, { view: PostView })                               // 写完回读
```

事务里用 `saveOnSession`，让「查存在」与「写」落在同一条连接上：

```ts
await db.transaction(async (session) => {
  const scoped = saveOnSession(db, session)
  await scoped(input, { id, code, status })
})
```

### 手边只有模型时：`saveModel`

`save` 的第一参必须是 `dto.input(...)` 的产物（上游签名如此）。而「按主键改几列」
的端点手里往往只有一个模型 —— `db.modelNamed('Post')`。这时用同语义的
`saveModel`，不必为一个调用声明一份 Input DTO：

```ts
const Post = db.modelNamed('Post')

await saveModel(db, Post, { id: '4', code: 'user', status: 0 })                 // UPSERT（缺省）
await saveModel(db, Post, [{ code: 'a', status: 1 }], { root: 'INSERT' })        // 批量
await saveModel(db, Post, { id: '4', status: 1 }, { root: 'UPDATE' })            // 无条件 UPDATE
await saveModel(db, Post, row, { view: PostView })                               // 写完回读
```

事务里对应 `saveModelOnSession(db, session)`。两条入口共用同一条写流水线
（`runWith()` → `saveOneWithPlan()`），差别只在「写入计划从哪来」：

| | `save` | `saveModel` |
| --- | --- | --- |
| 第一参 | `dto.input(...)` 产物 | 模型（`AnyModel`） |
| `obj` 的键 | Input 键（可 `.as()` 改名） | 模型属性名（驼峰） |
| 可空位来源 | Input 字段的 `nullable` | `EntityProp.nullable` |
| 未知键 | 编译期（`TypeOf<TInput>`） | 运行期抛错（列出可写键） |
| 计划来源 | `planOf(input, strategy)` | `planOfModel(model, strategy)` |

`tests/save-model.test.ts` 把两条入口**逐条对拍**：同一份数据先按模型写、再按
Input 写，断言落在库里那一行上，双方言各跑一遍。

### 手边只有模型**名**时：`saveNamed`

功能包的写侧端口是按名字收窄的（`Pick<Db, 'modelNamed' …>`），手里的恒常量就是
`'SystemUser'` / `'SystemDept'` 这样的名字，而不是模型对象：

```ts
import { saveNamed, saveNamedOnSession } from '@zjarlin/ts-grm-ext'

await saveNamed(db, 'SystemDept', { id: '105', name: '研发部' }, { root: 'UPDATE' })

await db.transaction(async (session) => {
  const write = saveNamedOnSession(db, session)
  await write('SystemUser', { id, username, status: 0 }, { root: 'INSERT' })
  await write('SystemDept', { id: deptId, updateTime: now }, { root: 'UPDATE' })
})
```

名字解析交给 `grm-db` 的 `modelNamed()`：打错时报
`grm-db: 没有名为 "X" 的模型` 并列出已注册的全部名字，可诊断；语义与 `saveModel`
**逐条相同**（同一条 `runModel()` → `runWith()`），只是「模型从哪来」不同。
事务内那版还会**按名字缓存写计划**：一个写端点常写同几张表（主行 + 关联目标行），
元数据反查每张表只做一次。

`tests/save-named.test.ts` 把两者**逐条对拍**（先按名写、再按模型写，断言库里那一行），
另钉两条只属于按名入口的判据：模型名打错在发 SQL 之前失败、事务里同名两次调用命中计划缓存。

## `options.root` 的五种模式

| 模式 | 行为 | 缺主键时 |
| --- | --- | --- |
| `UPSERT`（缺省） | 按主键查一次：存在则 UPDATE 提交过的列，不存在则 INSERT | 抛错 |
| `INSERT` | 无条件 INSERT | 由库决定（本仓主键是雪花值，库不生成） |
| `INSERT_IF_ABSENT` | 存在则一行不写（`$total = 0`），否则 INSERT | 抛错（无法判断存在性） |
| `UPDATE` | 无条件 UPDATE；不存在则 `$total = 0` | 抛错 |
| `NON_IDEMPOTENT_UPSERT` | 主键没给就 INSERT，给了就是 UPSERT | 插入 |

「提交过的列」= `obj` 上 `!== undefined` 的键。`undefined` 是「这次不动这一列」，
`null` 是「写 NULL」—— 两者必须分开，这条与上游 Input DTO 的 `fuzzy` 模式同义。

## 边界

- **只做标量列**。关联（`m2o` / `o2m` / `m2m`）与嵌入属性（`prop.embedded`）不支持：
  前者需要级联语义，后者落库为多列、必须在 `dto.input` 里逐个子属性映射。
  本仓的表没有 relation 声明，关联表按普通表读写，所以这条边界不影响现有模型。
- **不支持 `options.associated` / `options.dissociation`**：那是关联语义的开关，本层不做关联。
- **UPSERT 是「查一次 + 写一次」两步**。不是 `on conflict do update` ——
  后者在只提交部分列时会先撞 NOT NULL（下面有实测）。要原子性就把两步放进同一个事务。

## 为什么 UPSERT 不用 `on conflict`

`on conflict (id) do update set c = excluded.c` 在**只提交部分列**时会炸：两种方言
都在选择分支**之前**校验 NOT NULL。实测（`wt_grm_probe` 的 `pc` / `pd` 两表）：

```
PG:     23502  null value in column "code" violates not-null constraint
sql.js: SQLITE_CONSTRAINT_NOTNULL  NOT NULL constraint failed: t.code
```

连「只想探测存在」的 `on conflict do update set <主键> = excluded.<主键>` 也一样先撞
NOT NULL。而「更新已有行的两个列」是低代码 PATCH 最常见的用法，不能用「每次都提交全列」
绕过（那会把「没提交的列」清成 NULL）。所以预查是两种方言上唯一同形的路径。

## 19 位编号

存在性检查与 UPDATE 的定位条件都写成 `cast(主键 as text) = cast($1 as text)`
（sql.js 是 `?`）。两侧都 cast 才在两种方言上成立：

| 写法 | PostgreSQL | sql.js |
| --- | --- | --- |
| `id = cast($1 as text)` | `42883 operator does not exist: bigint = text` | 命中 |
| `cast(id as text) = cast($1 as text)` | 命中 | 命中 |
| `id = $1`（数字参数） | 命中 | **不命中**（sql.js 把 int8 解析成 double，末位已舍入） |

`cast(... as text)` 也是回读视图里取精确编号的唯一路径。

## 上游落地后：本包怎么退场

`@ts-grm/sql` 的 `save` 一旦实现（今天它还是
`async save(_input, _data, _options) { throw new Error("UnsupportedOperation") }`），
本包就该整体消失，**调用点一行不改**。四个入口的转交路径：

| 本包入口 | 上游落地后 | 调用点改动 |
| --- | --- | --- |
| `save(db, input, obj, options?)` | `db.client().save(input, obj, options)` | 无 |
| `saveOnSession(db, session)` | 事务里的 `session` 解出 client 再调同一个 `save` | 无 |
| `saveModel(db, model, obj, options?)` | `db.client().save(inputOfModel(model), obj, options)` | 无 |
| `saveNamed(db, name, obj, options?)` | `db.client().save(inputOfModel(db.modelNamed(name)), obj, options)` | 无 |

前两条是 1:1 转交；后两条差一步 `inputOfModel(model)` —— 因为上游 `save` 的第一参
只能是 `dto.input(...)` 的产物，而功能包手里常常只有一个模型名。那一步的可行性已经
钉住了（`tests/upstream-handoff.test.ts`）：**按 `declaredPropMap` 的属性名数组造一份
全列 Input，它的写入计划与 `planOfModel()` 逐字段相同**（含列序），所以两种写法落库是
同一行 —— 那条用例用同一份数据分别走「动态 Input + `save`」与「`saveModel`」对拍。

配方长这样（`as never` 是必要的：动态数组表达不了 `dto.input` 的类型层映射契约）：

```ts
function inputOfModel(model: AnyModel): unknown {
  const entity = spi.Entity.of(model) as unknown as { declaredPropMap: Map<string, unknown> }
  const names = [...entity.declaredPropMap.keys()]
  return dto.input(model as never, ((c: Record<string, unknown>) =>
    names.map((name) => c[name])) as never)
}
```

`Object.values(c)` **不行**：`fn` 收到的是 `DtoContext` 的 Proxy，`Object.keys()` 看到的是
上下文自己的字段，不是列访问器 —— 实测抛 `TypeError: mapping.toFields is not a function`。

「上游是否已经落地」由 `tests/upstream-save.test.ts` 这条**到期闹钟**看着：它断言的是
`UnsupportedOperation` 这句文案，上游改成真写入之后它会红，并直接在报错里列出退场步骤。

## 依赖

- `@ts-grm/core`（`dto.input` / `spi.Entity` / `SaveOptions` 的类型）
- `@zjarlin/grm-db`（`Db`、`DbSession`、策略与占位符；`textOf()` 给回读视图用）

测试脚本 `bun test tests` 跑真 PostgreSQL（`127.0.0.1:55432`）与 `sql.js` 双方言。

维护规则见 [AGENTS.md](./AGENTS.md)。
