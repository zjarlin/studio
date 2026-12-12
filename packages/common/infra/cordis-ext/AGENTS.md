# cordis-ext Agent 使用指南

`@zjarlin/cordis-ext` 是 Studio 的通用 DI 能力包：后端用 Cordis 管理插件生命周期，前端用 Vue 桥接同一个 InversifyJS 容器。

## 职责边界

- 只提供 DI 桥接、装饰器别名、注解 provider 聚合和 Fiber 生命周期清理，不负责业务服务源码扫描、HTTP 路由或业务配置。
- 服务键与端口类型由功能包的 `shared` 一起导出，例如 `@zjarlin/system-dict-ui/shared`；桥不再提供集中端口入口。
- `frontend/vue` 提供通用 Vue resolver 桥接；`frontend/vue-app` 提供 `VueAppRuntime`、`vueAppPlugin`、`createVuePlugin`、`createVueEffectPlugin` 与 `vueMountPlugin`，统一托管 Vue 应用生命周期。业务服务仍由 `@Component` / `@Single` 装饰器注册，不为业务 token 增加 Vue `app.provide()`。
- token 优先使用抽象类或 `createToken<T>(description)` 创建的类型化 `symbol`；公共 `get`、`getAll`、`bindClass`、`bindInstance` API 不接受弱类型字符串。
- Inversify 不扫描磁盘。带 `@Component`、`@Single`、`@Provides` 的模块必须在装载 DI 插件之前显式 import。
- 功能包把这些模块集中从 `./di` 导出；宿主依赖发现器只允许导入直接依赖包的 `./di`，禁止扫描源码目录、用 `import.meta.glob` 扫 provider、维护逐服务 import 清单，或写空 Cordis 插件来触发 import。

## 真实依赖入口

- `.` 与 `./backend` 都指向 `backend/index.ts`，导出 `InversifyBackend` 与后端装饰器；`./shared` 是**不含宿主桥接**的共享入口，只转出 `Single` / `inject` / token 等装饰器与类型，供功能包 `shared/api.ts` 使用；`./frontend` 是 UI 半边入口，导出 `InversifyUi`、编译期插件与 `createDecoratedContainer`；`./frontend/vue` 是 resolver 入口；`./frontend/vue-app` 是 Vue 应用生命周期入口。两个桥接子类共用 `backend/bridge.ts` 的同一份容器实现，不要复制第二套。
- 运行时依赖是 `@deepseek-ai/cordis`、`inversify`、`@inversifyjs/binding-decorators` 和 `reflect-metadata`。
- 包内已经导入 `reflect-metadata`；宿主不需要重复初始化，但仍应保持装饰器相关 tsconfig 选项开启。

## 公共 API

- `InversifyBackend` / `InversifyUi`：分别是后端与 UI 的 Cordis service（同一个 `InversifyBridgeBase` 的具名子类），提供 `ctx.di.get(token)`（`{ optional: true }` 表示可选能力）、`ctx.di.getAll(token)`、`bindClass`、`bindInstance`、`load`。单值读入口只有 `get` 一个名字：曾有的 `useService` / `getOptional` 已删除，因为前者与 Vue 组合式函数同名而返回值语义不同。前端只能从 `/frontend` 取 `InversifyUi`，后端功能包只能从 `/backend` 取 `InversifyBackend`。
- `CompiletimePlugin` / `resolveCompiletimePluginOrder`：宿主编译期生命周期契约；插件用 `@Single(CompiletimePlugin)` 注册，组合根只统一 `getAll()` 后按 `phase`（`provide` < `before-app` < `after-app` < `final`）+ `dependsOn` 拓扑执行 `apply()`。`final` 是「所有 `after-app` 之后」的收尾（装载业务插件、`mount()`），用来替代「把十几个类枚举进 `dependsOn`」。**陷阱**：`apply()` 依次 `await`、同步返回即完成，而 `after-app` 建的子 fiber 要等微任务队列跑完才启动 —— `final` 里同步读那种子 fiber 提供的服务会拿到 `undefined`。要么把消费写成 `root.plugin({ inject: [...] })`，要么把服务提前到 `after-app` 里同步建好（`plugin-market/di` 的两段式）。子类必须声明 `manifest`（`name` / `description` 必填；`category` / `publisher` 可省略，默认 `platform` / `内置平台`，在 `resolvedManifest` 里补齐），这就是插件市场的唯一清单来源；`id` 可省略，省略时等于 `manifest.name`；需要与显示文案解耦的机器键（`host/request`）时显式写 `manifest.id`。**不要从类名派生 id**：生产构建会改写类名，装饰器收到的也是压缩后的变量名（实测产物里是 `var SH=class extends V{...}`，最小复现跑出的 id 是 `vo`/`yo`）。`dependsOn` 保持实例字段（写成 getter 会与子类字段覆盖冲突）。
- 使用 `Symbol.for('业务服务名')` 作为 token 的注解类会被桥接层自动收集；特殊名称才声明可选的 `static provide`。桥接层用 DI 的 `getAll` 遍历注册项，再逐项调用 `ctx.provide(name, instance)`；业务包不再手写逐服务转发插件。
- `ctx.provide` 是桥接层的统一转发动作；普通业务 provider 不得自己逐个调用它。只有确实是运行期动态创建、无法用注解表达的外部实例，才使用 `bindClass` / `bindInstance`，并由当前 Fiber 管理 disposer。
- `Contribution`：多实现目录（贡献点）的公共基类，约束 `id`（同 token 内唯一，重复立刻抛错）与 `order`（升序，省略为 0）。**token 必须是抽象类**：`interface` 编译后被擦除，`@Single(Token)` / `getAll(Token)` 会 `ReferenceError`。
- `ctx.di.contribute(token, value)`：**追加**一条贡献点绑定，挂在调用方 Fiber 上，卸载自动摘除；同 token 内 `id` 重复立刻抛错。与 `bindInstance`（**替换**）语义不同，不要混用。运行期 / 可装卸贡献（市场插件、`./cordis-plugin`、`./layout-plugin`）必须用它：bridge 构造时只把**当时已求值**的 `@Single` 装进容器，之后再求值的模块不会补登记（实测既不在容器里、也不在 Cordis 服务名上），写错的症状是「装上了但界面不出现」而类型检查全绿。
- `Component()`：self binding，默认 transient。
- `Single(token?)`：singleton binding；传入抽象类或 `createToken` 创建的 symbol 时可收集多实现。
- `Provides(token)`：按 token 注册 provider，使用 Inversify 默认 transient 生命周期。
- `inject(token)` / `multiInject(token)`：类型化构造函数注入装饰器。
- 读入口各只有一个名字：容器（`ctx.di` / `DiContainerHandle`）用 `get(token)` / `get(token, { optional: true })` / `getAll(token)`；没有 `ctx` 时用同名同形的 `di`（`import { di } from '@zjarlin/cordis-ext/resolver'`，`di.get` / `di.get(token, { optional: true })` / `di.getAll` / `di.installed`）；只要解析函数不要视图时用 `resolveRequiredService(token)`（必选，未装配抛错）/ `getServiceOptional(token)`（容错，未装配返回 `undefined`，**返回类型是 `T | undefined` 所以漏判空是编译错误**）；Vue 组件用 `@zjarlin/cordis-ext/frontend/vue` 的 `useService(token, options?)` / `useAll(token)`。`use*` 前缀只属于 Vue 组合式函数（返回 `ComputedRef`、必须在 `setup` 内调用），容器方法一律返回普通值。
- 写入口也同名同义：`bindInstance(token, value)` 在 Cordis 宿主（`ctx.di`）与无 Cordis 句柄（`DiContainerHandle`）上是**同一个名字、同一个「替换」语义**。句柄上曾叫 `bind`，与原生 `container.bind(token).toConstantValue(...)`（Inversify 的链式 API，签名不同）同名前缀，读代码时分不清；`contribute(token, value)` 则是两处共用的「追加」语义。
- `di`：`ctx.di` 的**进程级只读视图**（`di.get(token)` / `di.get(token, { optional: true })` / `di.getAll(token)` / `di.installed`）。名字、读签名、判据都与 `ctx.di` 逐字相同（`get` / `getAll` 直接 `Pick` 自 `DiContainerHandle`），所以 `ctx.di`、`createHostContainer()` 句柄、`di` 之间可以机械搬运调用点。它是常量、没有状态、**没有写入口**（`bindInstance` / `contribute` / `bindClass` 仍只在 `ctx.di` 与 `DiContainerHandle` 上：绑定必须挂在 Fiber 或可 `dispose()` 的句柄上，否则卸载不会摘）。读的是**进程级** activeResolver（最后安装的那个宿主；单宿主时就是 `ctx.di` 那个容器）：Vue 组件里有 `useResolverScope` / `bindScopedService` 的作用域时用 `useService` / `useAll`，不要用 `di` 越过作用域。别再给它起 `koin` / `getOrNull` 这类第二套名字。
- `apply`：各半边的 Cordis 插件入口，使用 `await root.plugin(InversifyBackend)` / `await root.plugin(InversifyUi)` 装载。
- `createCompiletimeContext(bridge, { baseUrl? })` / `applyCompiletimePlugins(root, plugins?)`：**前后端同构的启动面**，住在 `backend/bootstrap.ts`，两半边入口各转出同一对函数（用例断言它们是同一个函数对象）。前者建根 + 装桥，后者 = `resolveCompiletimePluginOrder()` + `shouldApply()` 复核 + 每个节点建一条 Cordis 子 fiber 并 `await`，返回已应用清单。宿主只剩「传哪一半桥 + 组合根输入」；**不要**在宿主重写这段循环，也不要绕过 `shouldApply()`（症状是「声明了条件却照样装」，不报错）。`baseUrl` 必须由宿主传（后端 `import.meta.url`），浏览器省略。
- `useAll(token)`：取一个贡献点的**全部**实现，`ComputedRef<readonly T[]>`，已按 `order` 升序、引用稳定、随容器绑定变化重算并自带退订。页面不要自己 `subscribe + shallowRef`，也不要有第二个「贡献注册表」对象。
- `createVueDiPlugin(resolver)`：把唯一的通用解析器接入 Vue；`vueAppPlugin` / `createVuePlugin` / `createVueEffectPlugin` / `vueMountPlugin`：把 Vue 应用的创建、`app.use()`、初始化清理和挂载接入 Cordis Fiber；取服务只有 `useService(token)` 一个入口：缺省必选（未装配立即抛错），`{ optional: true }` 表示可选能力，`{ reactive: true }` 返回随容器装卸重算的 `ComputedRef`。组件不使用 Vue `inject`。每个应用绑定自己的解析器，布局用 `bindScopedService` 绑定局部值；嵌入的独立容器使用 `useResolverScope`。

## 生命周期规则

`bindClass`、`bindInstance` 和 `load` 必须从插件的 `ctx.di` 调用。Cordis 会通过服务代理把清理动作登记到当前 Fiber；插件卸载时，对应 binding 或 ContainerModule 会自动移除。不要维护全局 Container，也不要在业务插件里直接 `new Container()`。

## 取「插件清单」不需要 Inversify

`getAll()` 是**服务**目录；**插件**目录在 Cordis 自己身上，`ctx.registry` 就是那张表：

- `size` / `keys()`（plugin callback）/ `values()`（`Plugin.Runtime`：`name`、`fibers`、`callback`、
  `Config?`）/ `entries()` / `forEach()` / `has(plugin)` / `get(plugin)` / `delete(plugin)`。
- `ctx.registry` 每次读都是**新代理**（`===` 不稳定），共用同一份内部记录，子 context 继承。
- `runtime.name` 来自 `plugin.name`。**对象插件必须显式写 `name`**：`{ apply() {} }` 的 key 是
  `apply`，Cordis 把 `name === 'apply'` 归一成 `undefined`，清单里就是一条读不出名字的记录。
- **类插件的 `runtime.name` 是类名**，生产构建压成 `vo` / `SH` 这类短名 → 不能当稳定 id。
  要机器键就用 `plugin.name` / `CompiletimePlugin.manifest.id`。
- 清单是「活着的」：最后一个 fiber dispose 后 runtime 记录被移除。
- 服务清单走 `ctx.reflect.props`（`type === 'service'` 的键），`ctx.provide()` 之后才出现。
  插件清单与服务清单互不重叠。

这几条由 `tests/registry-catalog.test.ts` 钉住（5 条）。写运维面板 / 诊断脚本时不要
为了「列插件」去引 Inversify —— 那是两个不同的问题。

## 验证

```bash
cd studio/packages/common/infra/cordis-ext
bun x tsc --noEmit -p tsconfig.json
bun test tests      # 7 个文件全绿（59 条）
```

`inversify@8.3.0` 对同一 token 的重复绑定是**后者覆盖前者**，不报「Ambiguous bindings」；
`bindInstance` 因此是「替换」语义，它的 Fiber 卸载断言按这个语义写。要歧义错得用两条
`contribute()`（多绑定），`get keeps Inversify's ambiguous-binding error` 就是这么构造的。

本地可做编辑与静态核对；bun 用例与发布验收在容器或 182 TeamCity 执行。
