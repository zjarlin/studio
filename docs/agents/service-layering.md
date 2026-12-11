# 后端服务命名与分层（含目录写法 / Controller 形状 / 样板包 / 组合根）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 后端服务命名与分层（Service / ServiceImpl / Repository）

**`Store` 不再是后端类型的合法结尾。** 契约、服务、实现、持久化一律按下面的名字说话：

| 角色         | 命名             | 位置                                                      | 职责                           |
| ------------ | ---------------- | --------------------------------------------------------- | ------------------------------ |
| 契约 / token | `XxxService`     | 功能包 `shared/`（`interface` 或抽象类 + `Symbol` token） | 对外语义，页面与其它功能只认它 |
| 服务实现     | `XxxServiceImpl` | 功能包 `backend/`                                         | 业务编排、事务边界、授权判定   |
| 持久化       | `XxxRepository`  | 功能包 `backend/`                                         | 只做数据访问，不写业务判断     |

- **复杂业务**（跨聚合、外部副作用、事务或授权编排）：`Controller` 只做传输编排 → 注入 `XxxService`（或直接用契约）→ 实现是 `XxxServiceImpl` → 需要落库时由实现注入 `XxxRepository`。Service 不直接拼 SQL 表名，Repository 不判断租户、权限或业务规则。
- **简单业务**：一个 `XxxService` 直接做完业务即可，注入 `XxxRepository`（或平台 `DbConnection`）后落库；没有第二个实现、没有独立事务边界时，不要为了「分层整齐」再补一层 `ServiceImpl` 或 `Repository` 包装。
- **禁止**新增 `*Store`、`*Helper`、`*Util` 结尾的后端业务/数据访问类型；这些名字既不表达职责边界，也容易把「存一份」「帮一手」拼成新的隐式层。真正的 Vue / pinia 前端状态容器不受此限（`useUserStore`、`formStore` 这类是前端运行态，不是后端类型）。`*Manager` 只保留给确实拥有生命周期的资源（跨进程锁、连接池、任务/会话登记，如 `AgentResponseTaskManager`），不要拿它当业务层或数据访问层的别名。
- **存量**：`RuntimeResourceStore`、`ScadaAssetStore`、`CacheStore`、`DeviceCredentialStore` 等历史命名按现有源码维护；新增或改动该文件时顺手收敛为 `*Repository` / `*Service`，不要为了「统一」做一次与业务无关的全仓改名，也不要新增 `typealias` 或兼容名称桥接旧名。
- 实现绑定具体传输时，传输词放前缀、`ServiceImpl` 放结尾：`HttpDatabaseSettingsServiceImpl`、`LocalCaptchaServiceImpl`；存量 `HttpXxxService` 是同一实现的既有写法，迁移到该文件时再收敛，新代码不再新增这种形态。
- 契约与实现分处 `shared/` 与 `backend/` 时，DI 只绑定 `XxxServiceImpl`，页面与其它功能只 import `shared` 的 `XxxService`；不要在 `shared` 里塞默认实现，也不要把 `ServiceImpl` 直接暴露给 `frontend/`。

### 后端目录与写法：`controller / service / model` 三层

后端半边（功能包的 `backend/`）**按职责建子目录**，不要把所有 `.ts` 平铺在 `backend/` 根下：

| 目录                  | 放什么                                                                                                                    | 依赖方向                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `backend/controller/` | 端点编排：`@Single(ApiController) class XxxController extends ApiController`，声明 `routeKey` 与 `routeApp`               | 只依赖 `service/` 与 `model/`        |
| `backend/service/`    | 业务与事务：`@Single() class XxxService`（简单业务）；复杂业务拆 `XxxServiceImpl`                                         | 依赖 `model/` 与平台能力（`GRM_DB`） |
| `backend/model/`      | 行形状、DTO、写入形状；**没有逻辑、没有 IO**                                                                              | 谁都能 import 它                     |
| `backend/repository/` | 只做数据访问，不写业务判断。**仅当需要时才有**：直接注入 `GRM_DB`（或收窄成 `Pick<Db, …>`）就能写完的，不要为分层再造一层 | 依赖 `model/`                        |

- 包根只留 `di.ts`（前端 HTTP 适配器入口）与 `index.ts`（后端公共出口）；其余一律进上面三个目录。
- `index.ts` 是后端对外的**唯一**出口，同时导出 Controller 与 Service；测试与宿主只从这里取。
- `model/` 与 `service/` 的边界是硬边界：`service/` 里出现的 SQL 常量、投影列、实体名不算模型，模型只描述**对外形状**（`XxxView` / `XxxPage` / `XxxWriteView` / `XxxCommand`）。读侧与写侧形状不同就写两个类型，**不要合并**——它们对应不同的传输契约（读侧分页形状 != 写侧响应形状）。

### Controller 写法（唯一形状）

```ts
// backend/controller/post-controller.ts
import { ApiController, defineRouteApp } from "@zjarlin/platform-http/backend";
import { inject, Single } from "@zjarlin/cordis-ext/backend";
import { PostReadService } from "../service/post-read.ts";
import { PostWriteService } from "../service/post-write.ts";

@Single(ApiController) // 登记进 ApiController 目录（getAll 收集）
export class PostController extends ApiController {
  readonly routeKey = "/system/post"; // 路由前缀，与宿主菜单 component 一致

  readonly routeApp; // defineRouteApp 产出的 RouteApp

  constructor(
    @inject(PostReadService) private readonly read: PostReadService,
    @inject(PostWriteService) private readonly write: PostWriteService,
  ) {
    super();
    this.routeApp = this.defineRoutes(); // 必须在构造函数里，不能写字段初始化器
  }

  private defineRoutes() {
    return defineRouteApp(this.routeKey, (app) =>
      // 处理器**不收** `context`：鉴权由 `defineRouteApp` 织的切面在进处理器之前完成，
      // 身份 / 租户由服务层用 `requireCurrentPrincipal()` / `currentVisitTenantId()` 现取。
      app.get("/page", ({ request }) =>
        this.read.findPage(searchParamsOf(request), /* … */)),
    );
  }
}
```

处理器形参的判据：**只解构真正用得到的**。`request`（查询串 / 请求头 / 原始字节）、
`rawBody` / `body` / `query` / `params` / `set` 是传输形状；`context` 只在需要
`accessToken`（登出、改密码要撤销当前令牌）这类**本次请求凭据**时才解构 ——
登录主体与访问租户不属于这类，它们分别是 `requireCurrentPrincipal()` 与
`currentVisitTenantId()`。

四条不可省的约束（每条都在真实宿主上实测过，违反后症状都在别处）：

1. **`@inject(Token)` 必须显式写，不能依赖类型推断。** 功能包的 tsconfig 不开 `emitDecoratorMetadata`（Bun 只按**进程级** tsconfig 决定是否生成 `design:paramtypes`，包级设置无效）。省略后报 `Found unexpected missing metadata on type "X"`。
2. **`routeApp` 在构造函数里赋值，不写字段初始化器。** 求值顺序是 `super()` → 字段初始化 → 参数属性赋值，字段初始化阶段 `this.read` 还是 `undefined`。**唯一例外**：`routeApp` 是否挂载取决于宿主**可选端口**的 Controller，必须改成 getter（见下面第 5 条），否则会被 eager 实例化钉死在「端口还没绑」的那一刻。
3. **服务用自己的类做 token，不复用页面的 `XxxService` 抽象类。** 页面的抽象类已被前端 HTTP 适配器 `@Single(XxxService)` 绑定；后端实现再绑同一个 token 会让 `get()` 报 `Ambiguous bindings`，而 `getAll()` 只是静默返回两个（失败点离得很远）。Koin 的 `@Single` 默认也是「类自身为 token」，语义一致。
4. **可选构造参数必须标 `@unmanaged()`。** TypeScript 的可选参数仍计入 `constructor.length`，Inversify 会要求那一位也有注入元数据，缺了就在**桥接构造期**抛错——此时所有 `@Single` 都还没装配，整个宿主起不来。
5. **宿主可选端口不要在构造期注入，改成调用期 `getServiceOptional(token)`（或 `import { di } from '@zjarlin/cordis-ext/resolver'` 后的 `di.get(token, { optional: true })`，同一判据）。** `InversifyBackend` 在**每次 `bindInstance` 之后**都 `publishDecoratedProviders()`，对每个已满足依赖的 `@Single` provider 直接 `container.get(实现)`；而它是单例，之后再绑什么都不重算。宿主的真实顺序是「`registerGrmModels()` 绑 `GRM_DB` → 认证若干绑定 → 最后绑可选端口」，于是 `@optionalInject(PORT) private readonly port?: X` 在**生产形态**上永远是 `undefined`：端点静默 404、构建全绿、日志干净。`@optionalInject` 只解决「缺绑定不抛 `BINDING_NOT_FOUND`」，不解决「绑晚了看不见」。

   ```ts
   // ✅ 调用期现问容器；绑定顺序不再重要
   get available(): boolean { return this.deploymentOrUndefined() !== undefined }
   private deploymentOrUndefined() { return getServiceOptional(DEPLOYMENT) }

   // ❌ 构造期快照：宿主先绑 GRM_DB 时它被永久固化成 undefined
   constructor(@optionalInject(DEPLOYMENT) private readonly deployment?: Deployment) {}
   ```

   沿用这个钩子的现成样板：`common/infra/config-center` 的 `ConnectionSettingsService`（`available` 是 getter、端口调用期解析）与 `DatabaseConnectionController`（`routeApp` 是 getter）。判据用例在 `common/infra/config-center/tests/database-connection.test.ts`，它**刻意按宿主的绑定顺序**（先 `GRM_DB`、后部署端口）装配。

**Controller 的构造参数类型写契约、token 仍写实现类。** 例：`constructor(@inject(AreaService) private readonly area: AreaApi)`。容器注入真实实现，用例可以传 stub 把路由层单独测完；若把类型也写成具体类，路由层测试就只能 `as unknown as` 强行绕过私有字段。

### 样板包

两个已迁移的功能包是这条约定的**活样板**，新迁移照抄它们的形状：

| 包                      | 形态                                                               | 证明的点                                                                                             |
| ----------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `system/system-post`    | 读写拆两个 Service，Controller 串联 14 端点 + 3 条 `reserved`      | 通用 CRUD 形态、`@unmanaged()` 可选参数、Excel 未实现端点走 `reserved`                               |
| `system/system-area`    | 一个 Service 承载五个端点，树/命令形状全在 `model/`                | 依赖方向能压到最简（Controller → Service → `GRM_DB`），无 `repository/` 也成立                       |
| `common/infra/config-center`（`backend/connection/`） | Controller → Service 单链，Service 自己 `@inject(GRM_DB)` 复核账号 | 宿主**可选端口**的唯一正确形态：`available` / `routeApp` 都是 getter，端口调用期解析（绑定顺序无关） |

`system-area` 还多一条：Service 用 `@Single()` 登记后，**进程内端口**（业务插件读 `ctx.system.area`）与 **REST 路由**（`AreaController` 注入的同一个 token）拿到的是同一个单例。宿主里不许再写第二处 `new AreaService(db)`。

### 宿主装配（组合根唯一写法）

```ts
// backend-ts/src/app/host/application.ts —— 全仓唯一的后端组合根
// ① + ③ 来自 @zjarlin/cordis-ext，与前端 ui/src/quickstart/application.ts 是同一份实现
const root = await createCompiletimeContext(InversifyBackend, {
  baseUrl: import.meta.url,
});
root.di.bindInstance(HOST_OPTIONS, options); // ② 组合根输入，只此一处
await applyCompiletimePlugins(root); // 排序 + shouldApply() 复核 + 逐个 apply()
```

前端把 `InversifyBackend` 换成 `InversifyUi`、去掉第 ② 步就是全部差别；**不要在宿主里
重写这个循环**。`createCompiletimeContext` / `applyCompiletimePlugins` 住在
`packages/common/infra/cordis-ext/backend/bootstrap.ts`（两半边共用，只依赖 Cordis 类型），
`@zjarlin/cordis-ext/frontend` 也转出同一对函数 —— 用例里有「两个入口导出的是同一个
函数对象」的断言，防止有人给前端另写一份「差不多的」循环。

**没有**「逐条 `bindInstance` 绑端口」那一段了。端口（`GRM_DB` / `AUTH_*` /
`MENU_CATALOG_LOCK` / `RUNTIME_CRUD_ID_GENERATOR` / `HOST_HTTP`）由各自的
`@Single(CompiletimePlugin)` 宿主插件在自己 `apply()` 里绑，插件之间只通过 token 通信。
`plugins.ts` 里的八个阶段与职责见该文件头的表；`app/assembly.ts`（`listen: false`，
契约测试）与 `src/application.ts`（`listen: true`，生产）都只是 `startHost()` 的薄封装。

`GRM_DB`（ts-grm 的 `Db`）是**唯一**的库访问端口。`DB_CONNECTION` 这个 token
**已不存在**（2026-12-05 随 TypeORM 整层删掉）。`@zjarlin/platform-db` 那一层
**2026-12-06 已整包并入 `@zjarlin/tgm-ext`**：连接原语那一半进了 `@zjarlin/flyway-ts`
与 `tgm-ext` 的驱动表，纯函数词表成了 `@zjarlin/tgm-ext/shared`，`save` 一族成了
`@zjarlin/tgm-ext/backend` 的 `save/*`。`grep -rn 'typeorm' studio/packages backend-ts`
零命中；`@zjarlin/platform-db` 现在只应出现在「它去哪了」这类历史说明里。

`@zjarlin/ts-grm-ext` 是**唯一的例外**，而且是**临时**的：它是承接「TypeORM 形状
的调用点」的垫片（`manager()` / `transaction()` / `repoOf().createQueryBuilder()` /
`In()` / `affectedOf()`），本身只翻译属性名与方言占位符，真正的执行仍落到
`GRM_DB`。存在理由是把「换 ORM」与「改写 200+ 处调用点」拆成两次独立风险 ——
**新写的代码不要 import 它**，新增读写直接走 `tgm-ext` 的 `queries()` / `save/*`。
退役条件写在 `packages/common/infra-backend/ts-grm-ext/backend/index.ts` 的文件头
（三条都满足时整包删除）。

- 严禁 `new XxxService(options.db)` 手工拼装再传给 `xxxRouteApp()` —— 那是「装配知识散落在宿主」的旧形态，加了新依赖就要改宿主。
- 严禁宿主维护 Controller 的 import 清单；`getAll(ApiController)` 才是目录来源。批量迁移期间可以逐条 `root.di.get(XxxController)`，但不要同时保留旧的手工构造。
- `bindInstance` 必须在任何 `getAll` / `get` 之前：桥接在构造期解析不到端口会跳过（这是设计），但之后补绑不会让已构造的实例重新注入。
- 绑定**一次**就够：`GRM_DB` 的实例是装配层 `registerGrmModels()` 建出来的那一个 `Db`，所有 `@inject(GRM_DB)` 的服务拿到的都是它。
- **列插件清单不用 Inversify。** `getAll()` 是**服务**目录；**插件**目录在 Cordis 自己身上：`ctx.registry`（`size` / `keys()` / `values()` / `entries()` / `forEach()` / `has()` / `get()` / `delete()`）。四条坑：① 对象插件必须显式写 `name`（`{ apply() {} }` 的 key 是 `apply`，Cordis 会把这名字归一成 `undefined`）；② 类插件的 `runtime.name` 是**类名**，生产构建压成 `vo` / `SH`，不能当稳定 id，机器键用 `plugin.name` 或 `CompiletimePlugin.manifest.id`；③ `ctx.registry` 每次读都是新代理（`===` 不稳定），共享同一份记录；④ 最后一个 fiber dispose 后 runtime 记录会被移除。服务清单同理走 `ctx.reflect.props`（`type === 'service'`），两张表互不重叠。运维面板 / 诊断脚本按这些写，不要为了「列插件」去引 Inversify —— 契约见 `cordis-ext/tests/registry-catalog.test.ts`。
- **读 `ctx.di` 的 Fiber 必须在自己的 `inject` 里声明 `'di'`。** 两种写法都要写：服务类 `class SystemService extends Service { static inject = ['di'] }`；**匿名对象插件** `root.plugin({ name, inject: ['vue-app', 'di'], apply(ctx) { ctx.di… } })`。缺了不会报「读不到」，而是抛 `cannot get property "di" without inject`；`'di'` **不会**因为已经注入了别的服务（`'vue-app'`、`'host:i18n'`）而顺带可用。
  两处症状完全不同，别混：
  - **构造期**（服务类、`inject` 写在 `apply` 之前）→ 异常冒到组合根，整个宿主起不来，好查；
  - **`apply` 期**（匿名对象插件）→ 异常被记在那条子 Fiber 上（`fiber.state === 3`），**不冒泡到组合根、也不打断启动**。宿主里那些 `root.plugin({...})` 是 fire-and-forget，于是插件静默缺席：登录页、菜单、页签全都正常，只有它本该接上的东西不见。2026-11-30 的实际事故是 `VueDiCompiletimePlugin` 少写 `'di'` → Vue 侧 DI 桥从未安装 → 每个页面 `useService()` 抛「未装配服务」→ **点任何菜单都白屏**，而 typecheck / 构建 / 其余用例全绿。回归判据见 `ui/test/vue-di-install.test.ts`（直接断言真实插件建出的子 Fiber 到达就绪态，而不是只测一段同构代码）。
