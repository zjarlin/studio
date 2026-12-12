# 前端分层门禁（frontend-architecture-check）

页面只渲染，契约与 HTTP 默认实现（`shared/api.ts`）都归 `shared`，`backend/` 只放 ORM 实现，
页面用 `useService` 取实现。

## 为什么需要它

页面里各写各的 `interface` 与 `import request from '@zjarlin/http'`，代价不在写的那一刻：

```
改造前的典型形状（同一份后端契约被镜像三次）
  iot/device/index.vue      interface DeviceVO { id: string; name: string }   ← 复制 1
  iot/device/DeviceForm.vue interface DeviceVO { id: string; name: string }   ← 复制 2
  iot/alert/index.vue       interface DeviceVO { id: string }                 ← 复制 3（漏字段）
```

三份都不会因为后端改字段而报错（接口返回 `any`），只能靠人肉 grep。而直连传输层的页面
绑定了「宿主装了哪个 HTTP 门面」，换宿主、换演示数据、换 Electron sidecar 都要改页面。

同理，API 默认实现住在 `backend/di.ts` 时，`./di` 读起来像「服务端装配」：`backend/` 在本仓的
语义是 ORM、Repository、Controller、迁移与进程内端口，只有 Node 侧编译；而 `./di` 的默认实现
两侧编译同一份代码、只依赖 `shared/` 契约与 `HOST_REQUEST_CLIENT`。落点错了，后来的人就会把
「打哪个端点」的知识也塞进服务端目录。

## 检查规则

| # | rule | 判据 |
| --- | --- | --- |
| 1 | `vue-type-declaration` | `.vue` 的 `<script lang="ts">` **顶层**不得出现 `interface` / `type` / `enum` / `class` / `namespace` / `declare module` |
| 2 | `vue-transport-import`、`vue-direct-request` | `.vue` 不得 import 传输层（`@zjarlin/http`、`@zjarlin/http/client`、`@zjarlin/http/service`、`axios`、`ofetch`、`ky`），不得调用 `request.get(...)` / `fetch(...)` 一类请求方法 |
| 3 | `package-missing-shared`、`package-missing-di` | 包内出现 HTTP 调用时，清单必须同时导出 `./shared`（契约）与 `./di`（`shared/api.ts` 默认实现；汇总前后两侧的包可用包根 `di.ts`） |
| 4 | `di-transport-import` | `shared/api.ts` 不得 import 请求门面（`@zjarlin/http`、`@zjarlin/http/client`、`@zjarlin/http/service`、`axios`、`ofetch`、`ky`），传输只能 `@inject(HOST_REQUEST_CLIENT)` 从容器取。只 import `@zjarlin/http/contract`（token / 类型）不算；导出 `./contract` / `./client` 的传输层包本身豁免 |
| 5 | `di-impl-in-backend` | `backend/di.ts` 存在即报红。判据是文件是否存在，不看内容——`export * from '../shared/api.ts'` 能编译，但落点错了 |
| 6 | `host-token-ownership` | `cordis-ext` 不定义或转导 `HOST_*` 和宿主端口，不反向依赖功能包；全局 symbol 只使用桥自己的 `zjarlin.di.*` 命名空间。功能包从自己的 `shared` 发布契约。 |

宿主插件生命周期规格 R4.1 在后端兼容迁移阶段有单独的验收命令。从宿主仓库根运行 `node studio/scripts/frontend-architecture-check/cli.mjs . --host-plugin-lifecycle`，任一违规退出 1。

- `plugin-backend-import` 检查业务和系统包的 `frontend/`、`mobile/`、`shared/` 以及整个 `ui/src`。导入目标落在工作区任一包（含 `common`）的 `backend/` 就报错，包含类型导入、再导出和字面量动态导入。相对路径、别名和工作区包的浏览器条件出口按真实文件解析。[tgm-ext 的公开契约](../../packages/common/infra-backend/tgm-ext/AGENTS.md)中，`./shared`、`./contract` 与 `./drivers` 可以通过，门禁会核对目标文件并确认擦除类型后没有运行期导入。
- `controller-peer-backend-import` 检查各 `biz/**` 与 `system/**` 包的 `backend/controller`。Controller 导入另一个功能包的 `backend/` 会报错，跨功能包能力必须经 `shared/` 契约或宿主端口提供；`system-api/backend` 作为旧协议公共适配层例外。该规则同时进入常规门禁与 `--host-plugin-lifecycle`。[R4.1 的驱动域端口](../../packages/biz/iot/iot-driver/shared/driver-host-port.ts)
- `host-plugin-implementation` 检查 `backend-ts/src/app/host` 全树。对函数调用、构造调用及其传入的参数追踪 TypeScript 符号，按每个宿主文件列出引用到的业务插件具体类和函数以及定义位置。只引入类型、使用共享端口、以符号或抽象类取服务、加载注册模块都可以通过。此项仅检查调用处可静态解析的标识符和成员，不推断动态计算的目标。

判定用 TypeScript AST（宿主 `ui/node_modules/typescript`，与 `vue-tsc` 同一份编译器），
所以注释里写反例不会误报，`import type { X } from '...'` 也不会被当成类型声明。

### 为什么第 1 条只看「顶层」

函数体里的参数注解、`as` 断言是实现细节；把每个局部注解都赶进 `shared`，会把 `shared`
反向耦合到组件内部实现（例如 `InstanceType<typeof LocalComponent>`）。门禁只管可机械判定、
且确实造成重复契约的那一层：模块级声明。

组件私有的派生类型（`type Row = (typeof rows)[number]`）留在组件同切片的 `types.ts`，
或在组件里就地内联；不要为了过门禁把它塞进 `shared`。

## 例外台账

存量迁移期允许例外，写在 `baseline.json`：

```json
{
  "exceptions": [
    {
      "rule": "vue-type-declaration",
      "file": "studio/packages/biz/example/frontend/views/example/index.vue",
      "symbol": "ExampleVO",
      "reason": "该页面下一批迁移，接口仍在变动",
      "plan": "契约稳定后移到 shared/index.ts 并改用 useService"
    }
  ]
}
```

- 缺 `reason` 或 `plan` 直接判台账损坏（退出码 2）。
- 代码合规后例外仍留着，会被报成「已失效」，必须删掉。
- `symbol` / `line` 可选：不写时按 `file + rule` 豁免该文件该规则的全部命中。

## 用法

```bash
# 应用仓库根；非 0 即中断构建
node studio/scripts/frontend-architecture-check/cli.mjs
# 结构化输出（分批整改时按 package 聚合）
node studio/scripts/frontend-architecture-check/cli.mjs . --json
# 首批登记：把当前全部违规写进 baseline.json
node studio/scripts/frontend-architecture-check/cli.mjs . --update-baseline
# 门禁自身回归（27 条夹具，含负样本）
node --test studio/scripts/frontend-architecture-check/tests/index.test.mjs
```

## 标准迁移路径

1. 把页面里的模型搬到该功能包 `shared/index.ts`，同时把服务写成抽象类（抽象类即运行时 token）。
2. 新建 `shared/api.ts`，用 `@Single(Service)` 写 HTTP 默认实现，传输层用
   `constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient)` 注入
   （`import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'`）。
   不要写 `import request from '@zjarlin/http'`，也不要放回 `backend/di.ts`。
3. 清单加 `./shared` 与 `./di` 导出（`"./di": "./shared/api.ts"`）；宿主 `ui/src/host/registrations.ts` 会按包显式 import `./di`。
   若包内前后两侧都有 provider，用包根 `di.ts` re-export `./shared/api.ts` 与 `./frontend/di.ts`，`exports['./di']` 保持 `"./di.ts"`。
4. 页面改成 `useService(Service)`，删除本地的类型与 `request` 引用。
5. 跑门禁与该包测试；删除对应例外。

## 不做

- 不改后端协议与数据库迁移。
- 不把组件私有派生类型搬进 `shared`。
- 不把 `shared/api.ts` 再折进 `shared/index.ts`：`api.ts` 里 `class X extends Service` 依赖
  `index.ts` 声明的抽象类，index 再 re-export api 就成环，ESM 的 TDZ 会让容器装载阶段抛
  `Cannot access 'X' before initialization`。入口是 `exports['./di']`，不是 `index.ts`。
- 不重写页面交互与视觉；行为验收仍由 `ui/scripts/verify-*.mjs` 与 `ui` 的 `bun run test` 负责。
