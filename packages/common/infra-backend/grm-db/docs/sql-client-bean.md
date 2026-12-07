# `SQL_CLIENT`：可注入的 ts-grm 客户端 bean

## 装载

任何自己建立 Cordis + Inversify DI 桥的进程，都要在构造桥之前求值一次 `./di`：

```ts
import '@zjarlin/grm-db/di'
```

本仓的 `backend-ts/src/app/host/plugins.ts` 已经做了这次副作用 import。`@Single(SQL_CLIENT)`
在模块求值期登记，因此这一步必须早于 `InversifyBackend` 的构造。没有 DI 桥的独立进程
（当前 `src/processes/worker-standalone.ts`）直接持有 `Db`，不要按本页方式注入。

## 注入

```ts
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { SQL_CLIENT, type SqlClientHandle } from '@zjarlin/grm-db/backend'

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

## 验收命令的 cwd

装饰器元数据由 Bun 按**进程级** `tsconfig.json` 决定。仓库根没有 tsconfig，若从根直接跑
单文件测试，`emitDecoratorMetadata` 不会生效，`SqlClientBean` 会被判成缺少构造注入元数据。
请在包目录或宿主目录运行：

```bash
cd studio/packages/common/infra-backend/grm-db && bun test tests/sql-client-bean.test.ts
cd backend-ts && bun test tests/app/host-plugins.test.ts
```

## 边界

- 上游 `@ts-grm/sql@0.0.14` 的 `SqlClient.save()` 仍是 `UnsupportedOperation`。bean 不修复它，
  写仍走 `@zjarlin/grm-db` 的 `save` 一族。
- `rawSql` 由驱动安装，不是 `SqlClient.prototype` 扩展；返回数组行，细节见
  [`raw-sql.md`](raw-sql.md)。
