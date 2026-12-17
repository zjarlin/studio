# cordis-ext

`@zjarlin/cordis-ext` 把 Cordis 的插件生命周期接到 InversifyJS：Cordis 负责插件装载和卸载，Inversify 负责类型化 token、构造函数注入与多实现解析。

## 最小使用

```ts
import { Context } from "@deepseek-ai/cordis"
import { Component, Single, apply as diPlugin, createToken, multiInject } from "@zjarlin/cordis-ext"

abstract class DeviceDriver {
  abstract readonly name: string
}

@Single(DeviceDriver)
class ModbusDriver extends DeviceDriver {
  readonly name = "modbus"
}

@Component()
class DriverCatalog {
  constructor(@multiInject(DeviceDriver) readonly drivers: DeviceDriver[]) {}
}

const root = new Context()
await root.plugin(diPlugin)

// 容器上只有两个读入口：get（单值）与 getAll（全量）。后端不需要引入 Vue。
const drivers = root.di.getAll(DeviceDriver)
const catalog = root.di.get(DriverCatalog)
// 可选能力靠参数表达，不靠第二个方法名。
const optionalDriver = root.di.get(createToken<DeviceDriver>('OptionalDriver'), { optional: true })

const Catalog = createToken<DeviceDriver>("Catalog")
const selected = root.di.getAll(Catalog)
```

带装饰器的 provider 必须在 `root.plugin(diPlugin)` 之前被 import；本包不会扫描磁盘。动态插件可在自己的 `apply` 中调用 `ctx.di.bindClass(...)` 或 `ctx.di.bindInstance(...)`，绑定会随该插件 Fiber 自动解绑。

普通单例写 `@Single()`，按类注入：`root.di.get(LocalDeviceDriver)`。Cordis 默认以运行时类名首字母小写发布同一实例（`localDeviceDriver`）；若服务名需要跨构建保持稳定，可用 `static provide` 显式命名。需要替换实现或收集多实现时写 `@Single(sharedToken)`，调用方只依赖共享契约。

`get` 遇到多个绑定会抛 Inversify 的歧义错误；`getAll` 没有绑定时返回 `[]`，适合直接作为前端目录或下拉框数据源。

没有 `ctx` 的地方（模型顶层、独立 worker、端口模块、预览夹具）用同名的 `di` —— 就是
`ctx.di` 换个拿法，方法名、签名、判据逐字相同，写在绑定上没有区别：

```ts
import { di } from "@zjarlin/cordis-ext/resolver"

const sql = di.get(SQL_CLIENT)                          // = ctx.di.get(SQL_CLIENT)
const maybe = di.get(SQL_CLIENT, { optional: true })     // = ctx.di.get(..., { optional: true })
const all = di.getAll(DriverContribution)                // = ctx.di.getAll(...)
di.installed                                            // 当前有没有宿主装过解析器
```

`get` / `getAll` 的签名直接 `Pick` 自 `DiContainerHandle`，所以 `ctx.di`、一个
`createHostContainer()` 句柄、这个视图之间可以机械搬运调用点。它只读：写入口
（`bindInstance` / `contribute` / `bindClass`）只在 `ctx.di` 与 `DiContainerHandle` 上 ——
绑定必须挂在 Fiber 或可 `dispose()` 的句柄上，否则卸载不会摘。

`di` 读的是**进程级** `activeResolver`（最后安装的那个宿主；单宿主时就是 `ctx.di` 那个容器）：
Vue 组件里存在 `useResolverScope` / `bindScopedService` 作用域时仍要用 `useService` / `useAll`，
否则会越过作用域拿到外层实现。

**读入口各层只有一个名字**，这是刻意收敛的结果（同一个操作曾有三套写法，
调用点看不出哪个要 `.value`、哪个要 `await`）：

| 场合 | 取一个 | 取全部 |
| --- | --- | --- |
| 容器（`ctx.di` / `DiContainerHandle`） | `get(token)` / `get(token, { optional: true })` | `getAll(token)` |
| 同一个容器、没有 `ctx` 时（`di`，`@zjarlin/cordis-ext/resolver`） | `di.get(token)` / `di.get(token, { optional: true })` | `di.getAll(token)` |
| 只要解析函数、不要视图时（`@zjarlin/cordis-ext/resolver`） | `resolveRequiredService(token)`（必选，抛错）/ `getServiceOptional(token)`（容错，返回 `T \| undefined`） | `activeResolver().getAll(token)` |
| Vue 组合式函数（`frontend/vue`） | `useService(token)` / `useService(token, { optional: true })` / `{ reactive: true }` | `useAll(token)` |

`use*` 前缀**只**属于 Vue 组合式函数：`useService` 返回 `ComputedRef`（`reactive: true`）
且必须在 `setup` / `effectScope` 里调用。容器上的方法永远返回普通值，因此叫 `get` / `getAll` ——
两个同名的 `useService` 并列时，看代码的人分不出哪个要 `.value`。
`@Component`、`@Single`、`@Provides` 是注册注解，`bindInstance`（替换）/ `contribute`（追加）
是注册方法，**两侧宿主同名同义**：写入口既不叫 `get` 也不叫 `use*`，无 Cordis 句柄上也
不叫 `bind`（那个名字留给 Inversify 原生的链式 `container.bind(...)`）。

## 贡献点：一个 token 就是一张表

「多实现目录」（顶栏多一个按钮、设置多一个页签、侧栏多一条管理能力）不需要再发明注册表对象。
声明一个抽象类当 token，注册写进容器，消费就是 `getAll`：

```ts
import { Contribution } from "@zjarlin/cordis-ext/frontend"

abstract class HeaderAction extends Contribution {
  abstract readonly component: Component
}

// 形态二：插件 Fiber 内登记，卸载即摘除。市场条目、`./cordis-plugin`、`./layout-plugin`
// 都是运行期装载的，只能走这条（原因见下一节）。
class TenantSwitchAction extends HeaderAction {
  readonly id = "tenant-switch"
  readonly component = TenantSelect
  override readonly order = 100
}

root.di.contribute(HeaderAction, new TenantSwitchAction())
```

**前端槽位的真实落点全是形态二**，区别只在「谁在 `apply` 里贡献」：

| 槽位 | 贡献方 | `id` / `order` |
| --- | --- | --- |
| 顶栏租户切换器 | `system-tenant/frontend/layout-plugin.ts`（市场条目） | `system-tenant/tenant-selector` / 100 |
| 顶栏插件市场入口 | `plugin-market/frontend/header-entry.ts` 的入口插件（中性槽位 `@zjarlin/ui-ports/host` 的 `HeaderContribution`） | `plugin-market/header-entry` / 120 |
| 顶栏主题切换 | `layout/frontend/di.ts` 的 `LayoutHeaderThemeCompiletimePlugin` | `layout/theme-toggle` / 130 |
| 设置页签 | `layout/frontend/shell/settings-tabs.ts`（配置中心 / 数据库连接）、`login-ui/frontend/cordis-plugin.ts` … | 各自包名 |

**`Contribution` 子类**用形态一登记的，本仓目前只有后端 —— `@Single(EntityContribution)`
（`entity-model/backend/entities-contribution.ts`、`iot-device`、`iot-assembly`、
`scada-asset`、`system-tenant`）。它要求「类在容器构造之前就求值」，所以只能写在
宿主启动时静态 import 的模块里；前端槽位都是可装卸的，走形态二。

（`@Single(CompiletimePlugin)` 同样是模块求值期登记，但那是**插件清单**的 token，
不是 `Contribution` 实例 —— 它由组合根一次性 `getAll` 后逐个 `apply()`，与这里的
「多实现目录」是两件事。）

**形态一不享受 `id` 去重**：`@Single(Token)` 走 Inversify 多绑定，两条同 `id` 的静态贡献
会**同时留在 `getAll` 里**（实测），只有 `contribute()` 那一侧才立刻抛「贡献重复注册」。
静态注册时请自己保证 `id` 唯一。

三条约定来自 `Contribution`，消费方不必各自再定一套：

- `id`：同一 token 内唯一。`contribute()` 时**重复立刻抛错**，而不是让后注册者静默覆盖 ——
  覆盖的症状是「两个包都装了，界面只出现一个」，从代码里看不出来。
  （静态 `@Single` 那侧没有这道检查，见上面「形态一不享受 `id` 去重」。）
- `order`：升序，省略视为 `0`。`useAll()` 已按它排好序，消费方不要再排一次。
- token 必须是**抽象类**：`interface` 编译后被擦除，`@Single(Token)` / `getAll(Token)` 会直接
  `ReferenceError`。

`bindInstance`（**替换**）与 `contribute`（**追加**）是两个方法，不要混用：端口类的单值绑定
写 `bindInstance`，否则每次绑定都会往 `getAll` 里多压一份；反过来用 `bindInstance` 注册贡献点，
会把前一个贡献顶掉。

### 为什么运行期贡献必须用 `contribute()`，不能用 `@Single`

`InversifyBackend` / `InversifyUi` 构造时把**当时已经求值**的 `@Single` 注册表一次性装进容器，之后再求值的模块
不会补登记 —— 实测：bridge 之后动态 import 的 `@Single` 既不在容器里，也不出现在 Cordis 服务名上。
市场插件、`./cordis-plugin`、`./layout-plugin` 都是运行期装载的，只能用 `contribute()`；
写错的症状是「装上了但界面不出现」，而类型检查全绿。

`contribute()` 挂在**调用方** Fiber 上（`this.ctx` 已被 Cordis 换成调用方的），所以插件卸载时
绑定与贡献一起消失，不需要手工反注册。

Vue 侧用 `useAll(token)` 取全部实现：返回 `ComputedRef<readonly T[]>`，订阅
`subscribeResolverChange()`，按 `order` 升序，且**引用稳定**（列表逐项相同就返回上一次的数组，
避免任何一次无关的容器变更都让顶栏重渲染）。

编译期宿主能力统一继承 `CompiletimePlugin`，用 `@Single(CompiletimePlugin)` 注解注册；
组合根只执行一次 `getAll(CompiletimePlugin)`，`resolveCompiletimePluginOrder()` 按
`provide`（只绑定惰性端口）、`before-app`、`after-app`、`final` 分阶段并按 `dependsOn` 排序，
不能依赖更晚的阶段。组合根依序调用 `apply()`。插件契约位于
`@zjarlin/cordis-ext/frontend`，业务包可以直接复用，不要在宿主另定义同名基类。

## 启动同构面：`createCompiletimeContext` + `applyCompiletimePlugins`

「建根 → 装桥 → 排序 → 复核 → 逐个 `apply()`」这五步**只有一份实现**，在
`backend/bootstrap.ts`（只依赖 Cordis 类型，不碰 Vue；`frontend/index.ts` 转出同一对函数）。
`applyCompiletimePlugins()` 会为每个节点建一条真正的子 fiber（`inject: ['di']`），
所以 `ctx.registry` 能看到每个启动阶段，节点自己的端口绑定与 effect 也能随节点单独卸载；
根 fiber 卸载时 Cordis 按创建顺序逆序回收，依赖方先于被依赖方。

```ts
// UI 宿主：ui/src/quickstart/application.ts
const root = await createCompiletimeContext(InversifyUi)
await applyCompiletimePlugins(root)

// 后端宿主：backend-ts/src/app/host/application.ts
const root = await createCompiletimeContext(InversifyBackend, { baseUrl: import.meta.url })
root.di.bindInstance(HOST_OPTIONS, options)   // 唯一的宿主差异
await applyCompiletimePlugins(root)           // 返回真正 apply 过的清单
```

两条纪律：

- **`baseUrl` 由宿主给**，包里写死只会指到包目录。浏览器没有相对插件说明符，省略即可。
- **`shouldApply()` 只由 `applyCompiletimePlugins()` 问**。排序期只能按构建期条件剪枝
  （档位 / 演示模式），配置与会话是登录后才有的；跳过这一步的症状是「声明了条件却照样装」，
  运行时没有任何报错。以前两端各写一份循环时，这正是最容易漂移的一处。

第二个参数可以显式传清单（用例与诊断用）：`@Single` 的登记表是**进程级**的，
同一个 `bun test` 进程里跑多组夹具会互相看见对方的探针类。

通用 Vue 应用桥接位于 `@zjarlin/cordis-ext/frontend/vue-app`，不属于插件市场：

```ts
import { createApp } from "vue"
import { vueAppPlugin, createVuePlugin, vueMountPlugin } from "@zjarlin/cordis-ext/frontend/vue-app"

await root.plugin(vueAppPlugin, {
  app: createApp(App),
  mountTarget: "#app",
})
await root.plugin(createVuePlugin("host/router", router))
await root.plugin(vueMountPlugin)
```

`VueAppRuntime` 通过 `ctx.get("vue-app")` 提供应用实例，并让 `app.use()`、初始化函数和 `mount()` 都服从 Cordis Fiber 的装载与卸载。插件市场只依赖这个服务，不再拥有 Vue 生命周期实现。

`CompiletimePlugin` 的形状是 `CompiletimePlugin<Ctx extends Context = Context, Config = void>`，
因此需要配置的装配能力可以直接写成 `apply(ctx, config)`。如果同一个实例还要交给
Cordis 的 `ctx.plugin()`，调用 `plugin.toCordisPlugin()`；它会用闭包保留实例的 `this`，
不要直接把实例传给 Cordis（Cordis 会保存并调用裸的 `apply` 方法）。

| 阶段 | 用来做 |
| --- | --- |
| `provide` | 只绑端口。必须早于 `before-app`（配置中心构造期就解析端口） |
| `before-app` | 建运行期配置、会话、i18n 实例这类「应用起来之前就要有」的东西 |
| `after-app` | 把能力装进应用：Vue 插件、`app.provide`、市场卡片 |
| `final` | 所有 `after-app` 都已 `apply` 完成后的收尾：装载业务插件、`mount()` |

`final` 是为了让「最后一个」不靠枚举：以前宿主得把十几个内核插件类写进 `dependsOn` 才能保证
「业务插件在它们之后装载」，于是每搬一个插件进能力包，宿主就得改一次清单。有了 `final`，
「在所有 `after-app` 之后」就是阶段语义本身。

**`final` 的执行语义有一个陷阱**：组合根逐个 `await plugin.apply()`，同步返回即算完成，而
`after-app` 里建的 `inject: [...]` 子 fiber 要等当前微任务队列跑完才启动。所以 `final` 里
**同步读**一个由这种子 fiber 提供的服务会拿到 `undefined`。两条出路：用
`root.plugin({ inject: [...], apply })` 把消费也变成一个等待依赖的插件；或者**把服务本身
提前到 `after-app` 里同步建好**（`@zjarlin/plugin-market/di` 就是两段式：`PluginMarket`
服务先立，再建 `inject: ['vue-app']` 的子 fiber 把实例塞进组件树）。

每个子类必须声明 `manifest`：`name`、`description`，可选 `id` / `category` / `publisher` /
`version` / `builtIn`。这份清单挂在插件自己身上，插件市场直接用 `getAll(CompiletimePlugin)`
投影它渲染卡片，宿主**不再**另写 `definitions/*.ts` 之类第二份清单，也不要在 `providers.ts`
里重复描述同一个插件。

`category` 省略时是 `platform`、`publisher` 省略时是 `内置平台`
（`DEFAULT_COMPILETIME_PLUGIN_CATEGORY` / `DEFAULT_COMPILETIME_PLUGIN_PUBLISHER`）：
编译进宿主的插件绝大多数就是平台接线，不必在每份清单里抄一遍。只有落到
`layout` / `system` / `business` / `integration` / `developer` 这类别的分组，
或发布者不是平台本身时才显式写。默认值只在 `resolvedManifest` 里补一次。

`id` 省略时等于 `manifest.name`：`name` 是必填的字面量，市场卡片也只认它，再抄一遍 `id`
只是重复。需要与显示文案解耦的机器键（`host/request`）时显式写 `id`。两个插件解析出同一个
`id` 会在 `resolveCompiletimePluginOrder()` 阶段直接报错，不会静默覆盖市场记录。

**不要从类名派生 id。** 生产构建会改写类名，装饰器收到的也是压缩后的变量名——实测产物里是
`var SH=class extends V{...}; SH=U([H(V)],SH)`，一个最小复现跑出来的派生结果是 `["vo","yo"]`。
所以类名派生出来的 id 既不可读、也不跨构建稳定，不同 chunk 之间还可能撞成同一个短名。
（`output.keepNames` 能保住原名，但实测让产物 gzip +1.2MB / +16%，不值得为一个标识付这份体积。）

`resolvedManifest` 是「清单 + 已解析 id」，宿主投影与验收夹具都取它，避免各自拼 `{ ...manifest, id }`
时漏补 `id`，静默产出一条 `id: undefined` 的市场记录。

`dependsOn` 是实例字段而不是 getter：子类用 `override readonly dependsOn = [...]` 覆盖，
基类写成 getter 会让每个子类的字段覆盖都被 TypeScript 判定为不兼容（TS2610），
而且会静默遮蔽子类原型上的 getter。

前端功能遵循 Spring Boot Starter 风格：一个注解类，从包的 `./di` 导入，不改 `main.ts`。需要在市场安装、卸载的功能用 [`@Single(MarketPluginStarter)`](../plugin-market/README.md#写一个-starter)，而不是把插槽或监听器注册在宿主根上。普通服务仍用 `@Single()` 或 `@Single(契约类)`，不必实现 `apply`。

接口 token 使用 `Symbol.for("业务服务名")` 时，桥接层会自动把 symbol key 作为 Cordis 服务名；特殊名称才在实现类上声明可选的
`static provide`。桥接层用 `getAll` 遍历所有注解 provider，统一调用 `ctx.provide`，并让同一个 Inversify 实例继续承担生命周期。

Vue 页面通过 `@zjarlin/cordis-ext/frontend/vue` 的 `useService(token)` 解析服务，
**只有这一个入口**（不再有 `injectService` / `requireService` 两个别名）。三种形态靠第二参数表达：

```ts
useService(DeviceService)                            // 必选：未装配立即抛错
useService(CaptchaService, { optional: true })       // 可选：未装配返回 undefined
useService(IOT_DEVICE_SERVICE_TOKEN, { reactive: true }) // ComputedRef<T | undefined>
```

缺省是**必选**：缺装配属于宿主接线错误，静默降级只会让页面看起来「装了但每步都报错」。
可选能力必须显式写 `{ optional: true }`，页面自己决定「这个功能在不在」。同一个 token
有多个绑定时一律抛出配置错误，避免静默使用错误实现。Vue 应用只注册一次通用 resolver，
业务服务必须通过 `@Component` / `@Single` 装饰器进入 DI 容器，不要为每个服务调用 `app.provide()`。

`{ reactive: true }` 与 `useAll(token)` 用于**服务会随插件装卸变化**的页面（[`frontend/vue.ts`](./frontend/vue.ts)）：
它返回 `ComputedRef<T | undefined>`，订阅 `subscribeResolverChange()`，绑定一变就重算；
不带它时只在 `setup` 里读一次，之后容器里再怎么绑定/解绑都不会知道——卸载后页面仍握着失效实例，
看起来像「功能还在但每步都报错」。

```ts
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { reactive: true }) // ComputedRef<IotDeviceService | undefined>
// 模板里直接 `v-if="service"` 判在不在；脚本里是 `service.value?.xxx()`
```

它自带 `onScopeDispose` 退订，必须在组件 `setup` 或 `effectScope` 里调用。
模板里**不要**把结果收进普通对象再 `panels.service`：`<script setup>` 只解包顶层 ref，
对象里的 ref 恒为真，`v-if` 永远成立（详见 [`detail-workspace-panel/registry.ts`](../ui-kit/frontend/components/high-level/detail-workspace-panel/registry.ts) 的 `useWorkspacePanel`）。

## 插件清单：不需要 Inversify

`getAll()` 是**服务**目录；**插件**目录在 Cordis 自己身上，`ctx.registry` 就是那张表，
宿主诊断面板、启动耗时统计、插件开关清单都可以只用 Cordis 拿：

```ts
import { Context } from '@deepseek-ai/cordis'

const root = new Context()
// … root.plugin(...) 若干次

root.registry.size                       // 已注册插件 runtime 数（不是 fiber 数）
[...root.registry.values()]              // 每个 runtime：{ name, fibers, callback, Config? }
[...root.registry.entries()]             // [callback, runtime]
root.registry.get(somePlugin)?.fibers    // 某插件的全部活 fiber（同一插件装两次→2 条）
```

`runtime.name` 来自 `plugin.name`，四条坑都在这里：

1. **对象插件必须显式写 `name`**。`{ apply() {} }` 的 key 是 `apply`，Cordis 把
   `name === 'apply'` 归一成 `undefined` —— 清单里就是一条读不出名字的记录。
2. **类插件的 `runtime.name` 是类名**，生产构建会压成 `vo` / `SH` 这类短名，不能当稳定 id。
   要稳定标识就显式 `plugin.name = 'host/xxx'`（宿主 `CompiletimePlugin` 的 `manifest.id`
   本来就是干这个的）。
3. **`ctx.registry` 每次读都是新代理**（`root.registry !== root.registry`），别存下来做相等
   判断或当 Map key；它共享同一份内部记录，也随子 context 继承。
4. **清单是「活着的」**：最后一个 fiber dispose 后 runtime 记录会被移除。
   `registry.delete(plugin)` 会先 dispose 全部 fiber 再删记录。

服务清单同理不需要容器：`ctx.reflect.props` 里 `type === 'service'` 的键就是所有已声明服务
（`ctx.provide()` 之后才出现，`ctx.get(name)` 取当前值）。两张表**互不重叠**——provide 不会
往 registry 里塞条目。

契约由 `tests/registry-catalog.test.ts` 钉住（5 条：枚举、代理身份、名字来源、fiber 计数与
卸载、服务清单与插件清单分离）。

## 宿主端口：唯一注册表，Cordis 只是投影

宿主能力（配置、会话、权限、字典、用户、缓存、视口、i18n、路由、请求、消息、图标渲染；
i18n 的端口键与词条在 `@zjarlin/i18n/shared`，绑定发生在那个包的 `./di`）
不再是「每个端口一套 `configureHostXxx()` setter」。**唯一的注册表是 Inversify 容器**：

```ts
import { HOST_DICT } from '@zjarlin/system-dict-ui/shared'

// 有 Cordis 的宿主（应用壳）：绑定随当前 Fiber 解绑，并按 token 名投影到 ctx.get()
root.di.bindInstance(HOST_DICT, { getDictOptions, getDictMap, loadDictOptions })

// 无 Cordis 的宿主（独立预览 / 截图夹具 / 验收脚本）：一个容器就是全部注册表
import { createHostContainer } from '@zjarlin/cordis-ext/container'
const di = createHostContainer()
di.bindInstance(HOST_DICT, { getDictOptions })

// 页面图元沙箱：不引 Cordis、不引 Inversify，只装一份静态绑定表
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
installServiceResolver(createStaticResolver([[HOST_DICT, { getDictOptions }]]))
```

三处用的是同一个接缝（`ServiceResolver` = `{ getAll }`），所以同一进程里同一时刻只有一份
解析结果；包内 `di.get(HOST_DICT, { optional: true })` 读到的永远是它。

| 入口 | 用途 | 依赖 |
|---|---|---|
| `@zjarlin/cordis-ext/backend` | Cordis 后端宿主：`InversifyBackend`、装饰器、`CompiletimePlugin` 契约（不含 Vue） | Cordis + Inversify |
| `@zjarlin/cordis-ext/shared` | 共享契约：`Single` / `inject` / token，**不导出** `InversifyBackend` / `InversifyUi`；功能包 `shared/api.ts` 的 HTTP 默认实现从这里取装饰器 | 仅 Inversify |
| `@zjarlin/cordis-ext/frontend` | Cordis UI 宿主：`InversifyUi`、`CompiletimePlugin`、`createDecoratedContainer()` | Cordis + Inversify |
| `@zjarlin/cordis-ext/container` | 无 Cordis 宿主：`createHostContainer()`（绑定即广播）、`di` 视图 | 仅 Inversify |
| `@zjarlin/cordis-ext/resolver` | 只读接缝：`di` / `getServiceOptional` / `onResolverChange` / `createStaticResolver` | 零依赖 |

端口模块（如 `@ui-kit/host/dict`）只写「从容器取 → 维护 live binding」：

```ts
const current = () => getServiceOptional(HOST_DICT) ?? fallback
let port = current()
onResolverChange(() => { port = current() })
```

因此绑定顺序无关、可替换、可解绑；不要为端口新增 `configureXxx()` 之类的模块级 setter，
也不要为同一个能力再建第二个注册表。
