# cordis-ext Agent 使用指南

`@zjarlin/cordis-ext` 是 Studio 的通用 DI 能力包：后端用 Cordis 管理插件生命周期，前端用 Vue 桥接同一个 InversifyJS 容器。

## 职责边界

- 只提供 DI 桥接、装饰器别名、注解 provider 聚合和 Fiber 生命周期清理，不负责业务服务源码扫描、HTTP 路由或业务配置。
- 服务键与端口类型由功能包的 `shared` 一起导出，例如 `@zjarlin/system-dict-ui/shared`；桥不再提供集中端口入口。
- `frontend/` 只提供通用 Vue resolver 桥接；业务服务仍由 `@Component` / `@Single` 装饰器注册，不为业务 token 增加 Vue `app.provide()`。
- token 优先使用抽象类或 `createToken<T>(description)` 创建的类型化 `symbol`；公共 `get`、`getAll`、`bindClass`、`bindInstance` API 不接受弱类型字符串。
- Inversify 不扫描磁盘。带 `@Component`、`@Single`、`@Provides` 的模块必须在装载 DI 插件之前显式 import。
- 功能包把这些模块集中从 `./di` 导出；宿主依赖发现器只允许导入直接依赖包的 `./di`，禁止扫描源码目录、用 `import.meta.glob` 扫 provider、维护逐服务 import 清单，或写空 Cordis 插件来触发 import。

## 真实依赖入口

- `.` 与 `./backend` 都指向 `backend/index.ts`。
- 运行时依赖是 `@deepseek-ai/cordis`、`inversify`、`@inversifyjs/binding-decorators` 和 `reflect-metadata`。
- 包内已经导入 `reflect-metadata`；宿主不需要重复初始化，但仍应保持装饰器相关 tsconfig 选项开启。

## 公共 API

- `InversifyBridge`：Cordis service，提供 `ctx.di.get(token)`、`ctx.di.getAll(token)`、`bindClass`、`bindInstance`、`load`。
- `CompiletimePlugin` / `resolveCompiletimePluginOrder`：宿主编译期生命周期契约；插件用 `@Single(CompiletimePlugin)` 注册，组合根只统一 `getAll()` 后按 `dependsOn` 拓扑执行 `apply()`。子类必须声明 `manifest`（`name` / `description` + 可选分类等），这就是插件市场的唯一清单来源；`id` 可省略，省略时等于 `manifest.name`；需要与显示文案解耦的机器键（`host/request`）时显式写 `manifest.id`。**不要从类名派生 id**：生产构建会改写类名，装饰器收到的也是压缩后的变量名（实测产物里是 `var SH=class extends V{...}`，最小复现跑出的 id 是 `vo`/`yo`）。`dependsOn` 保持实例字段（写成 getter 会与子类字段覆盖冲突）。
- 使用 `Symbol.for('业务服务名')` 作为 token 的注解类会被桥接层自动收集；特殊名称才声明可选的 `static provide`。桥接层用 DI 的 `getAll` 遍历注册项，再逐项调用 `ctx.provide(name, instance)`；业务包不再手写逐服务转发插件。
- `ctx.provide` 是桥接层的统一转发动作；普通业务 provider 不得自己逐个调用它。只有确实是运行期动态创建、无法用注解表达的外部实例，才使用 `bindClass` / `bindInstance`，并由当前 Fiber 管理 disposer。
- `Component()`：self binding，默认 transient。
- `Single(token?)`：singleton binding；传入抽象类或 `createToken` 创建的 symbol 时可收集多实现。
- `Provides(token)`：按 token 注册 provider，使用 Inversify 默认 transient 生命周期。
- `inject(token)` / `multiInject(token)`：类型化构造函数注入装饰器。
- `apply`：Cordis 插件入口，使用 `await root.plugin(diPlugin)` 装载。
- `createVueDiPlugin(resolver)`：把唯一的通用解析器接入 Vue；页面使用 `injectService(token)`，缺少绑定时得到 `undefined`，多绑定时抛配置错误。

## 生命周期规则

`bindClass`、`bindInstance` 和 `load` 必须从插件的 `ctx.di` 调用。Cordis 会通过服务代理把清理动作登记到当前 Fiber；插件卸载时，对应 binding 或 ContainerModule 会自动移除。不要维护全局 Container，也不要在业务插件里直接 `new Container()`。

## 验证

```bash
cd studio/packages/common/cordis-ext
pnpm typecheck
pnpm test
```

本地可做编辑与静态核对；上面的 `pnpm test` / `pnpm typecheck` 主要覆盖前端，bun 用例与发布验收在容器或 182 TeamCity 执行。
