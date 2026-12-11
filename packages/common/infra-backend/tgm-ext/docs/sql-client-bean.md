# 裸 ts-grm 客户端：`sqlClient` 门面与 `SQL_CLIENT` bean

同一件事的两个入口，共用一份代理实现（`backend/sql-client-handle.ts`）：

| 入口 | 形态 | 用在 |
| --- | --- | --- |
| `import { sqlClient } from '@zjarlin/tgm-ext'` | 模块级常量，**免注入** | 没有构造器的位置：模块函数、独立 worker、端口模块、排障脚本 |
| `@inject(SQL_CLIENT)` | 容器 bean，可注入 | 已经是一个 `@Single` 类的服务；或需要按调用方 Fiber 决定生命周期的位置 |

两者都不是 `GRM_DB` 的替代品，分工见文末。**不要**为了让 `sqlClient` 能答话而在调用点
自己 `new` 一个客户端：那会绕过模型热插拔，而且与容器里的 `Db` 不是同一条连接。

## 免注入：`sqlClient`

```ts
import { sqlClient } from '@zjarlin/tgm-ext'

const rows = await sqlClient.rawSql('select id, code from system_post where id = ?', [1])
const snapshot = sqlClient.current()   // 固定同一代客户端
```

- 对象身份是常量：跨宿主重装、模型热插拔都不会换引用；
- 每次成员访问现解析（容器 → `SQL_CLIENT` bean → `Db.client()`），所以换代之后
  同一次调用落到新一代客户端；
- 内省成员（`then` / `toJSON` / `toString` / `inspect` / symbol）不转发，`await sqlClient`
  与日志输出不会提前建客户端；
- 解析走 `@zjarlin/cordis-ext/resolver` 的进程级解析器（最后安装的宿主答话）。那是零依赖窄入口，
  根入口因此**不背 Inversify 与装饰器反射** —— 而 `@zjarlin/tgm-ext` 的根入口同时被浏览器侧
  的夹具引用，这条边界有打包探针守着。

解析是惰性的：**没有被装配时，import 不报错**，第一次访问成员才抛：

```
未装配 sqlClient：宿主需要先 import '@zjarlin/tgm-ext/di'（登记 SQL_CLIENT bean），
并 root.di.bindInstance(GRM_DB, db)。没有 DI 桥的独立进程请直接持有 Db，改调 db.client()。
```

## 装载

任何自己建立 Cordis + Inversify DI 桥的进程，都要在构造桥之前求值一次 `./di`：

```ts
import '@zjarlin/tgm-ext/di'
```

本仓的 `backend-ts/src/app/host/plugins.ts` 已经做了这次副作用 import。`@Single(SQL_CLIENT)`
在模块求值期登记，因此这一步必须早于 `InversifyBackend` 的构造。没有 DI 桥的独立进程
（当前 `src/processes/worker-standalone.ts`）直接持有 `Db`，不要按本页方式注入。

## 注入

```ts
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { SQL_CLIENT, type SqlClientHandle } from '@zjarlin/tgm-ext/backend'

@Single()
export class ExampleService {
  constructor(@inject(SQL_CLIENT) private readonly sql: SqlClientHandle) {}
}
```

`SqlClientHandle` 是上游 `SqlClient` 加一个 `current()`。bean 是稳定代理：每次成员访问都重新解析
`Db.client()`。模型热插拔后，业务方持有的对象身份不变，实际执行落在新一代客户端上。

需要多次调用共享同一代快照时，显式取一次：

```ts
const sql = root.di.get(SQL_CLIENT).current()
```

## 与 `GRM_DB` 的分工

- `GRM_DB` 是 `Db` 语义端口。业务读写应继续注入它，走 `reads` / `queries` / `writes` /
  `transaction`，因为那里带着视图投影、`bigint -> text` 与写事务约束。
- `SQL_CLIENT` 是裸 ts-grm `SqlClient`，供 `findMany` / `createQuery` / `execute` 这类原生
  调用点使用。它不是 `GRM_DB` 的替代品。

## 验收

包内用例分两组，都只看行为不看实现：

```bash
cd studio/packages/common/infra-backend/tgm-ext
bun test tests/sql-client-facade.test.ts   # 门面：未装配 / 同一代 / 热插拔 / 宿主卸载
bun test tests/sql-client-bean.test.ts     # bean：注入 / 身份稳定 / 内省不建客户端
```

宿主侧再加一条真实启动断言（`backend-ts/tests/app/host-plugins.test.ts`）：门面在 `startHost()`
之后免注入可用，且与容器里 `SQL_CLIENT` 解析到同一代客户端。

## 验收命令的 cwd

装饰器元数据由 Bun 按**进程级** `tsconfig.json` 决定。仓库根没有 tsconfig，若从根直接跑
单文件测试，`emitDecoratorMetadata` 不会生效，`SqlClientBean` 会被判成缺少构造注入元数据。
请在包目录或宿主目录运行：

```bash
cd studio/packages/common/infra-backend/tgm-ext && bun test tests/sql-client-bean.test.ts
cd backend-ts && bun test tests/app/host-plugins.test.ts
```

## 边界

- 上游 `@ts-grm/sql@0.0.14` 的 `SqlClient.save()` 仍是 `UnsupportedOperation`。bean 不修复它，
  写仍走 `@zjarlin/tgm-ext` 的 `save` 一族。
- `rawSql` 由驱动安装，不是 `SqlClient.prototype` 扩展；返回数组行，细节见
  [`raw-sql.md`](raw-sql.md)。
