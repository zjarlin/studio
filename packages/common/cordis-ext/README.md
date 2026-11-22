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
const drivers = root.di.getAll(DeviceDriver)
const catalog = root.di.get(DriverCatalog)

const Catalog = createToken<DeviceDriver>("Catalog")
const selected = root.di.getAll(Catalog)
```

带装饰器的 provider 必须在 `root.plugin(diPlugin)` 之前被 import；本包不会扫描磁盘。动态插件可在自己的 `apply` 中调用 `ctx.di.bindClass(...)` 或 `ctx.di.bindInstance(...)`，绑定会随该插件 Fiber 自动解绑。

普通单例写 `@Single()`，按类注入：`root.di.get(LocalDeviceDriver)`。Cordis 默认以运行时类名首字母小写发布同一实例（`localDeviceDriver`）；若服务名需要跨构建保持稳定，可用 `static provide` 显式命名。需要替换实现或收集多实现时写 `@Single(sharedToken)`，调用方只依赖共享契约。

`get` 遇到多个绑定会抛 Inversify 的歧义错误；`getAll` 没有绑定时返回 `[]`，适合直接作为前端目录或下拉框数据源。

编译期宿主能力统一继承 `CompiletimePlugin`，用 `@Single(CompiletimePlugin)` 注解注册；
组合根只执行一次 `getAll(CompiletimePlugin)`，`resolveCompiletimePluginOrder()` 按
`provide`（只绑定惰性端口）、`before-app`、`after-app` 分阶段并按 `dependsOn` 排序，不能依赖更晚的阶段。组合根依序调用 `apply()`。插件契约位于
`@zjarlin/cordis-ext/frontend`，业务包可以直接复用，不要在宿主另定义同名基类。

每个子类必须声明 `manifest`：`name`、`description`，可选 `id` / `category` / `publisher` /
`version` / `builtIn`。这份清单挂在插件自己身上，插件市场直接用 `getAll(CompiletimePlugin)`
投影它渲染卡片，宿主**不再**另写 `definitions/*.ts` 之类第二份清单，也不要在 `providers.ts`
里重复描述同一个插件。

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

Vue 页面通过 `@zjarlin/cordis-ext/frontend/vue` 的 `injectService(token)` 解析服务。没有
resolver 或没有绑定时返回 `undefined`，页面可以按可选能力处理；同一个 token 有多个绑定时抛出配置错误，避免静默使用错误实现。Vue 应用只注册一次通用 resolver，业务服务必须通过 `@Component` / `@Single` 装饰器进入 DI 容器，不要为每个服务调用 `app.provide()`。

**服务会随插件装卸变化时，用 `useService(token)` 而不是 `injectService(token)`**
（[`frontend/vue.ts`](./frontend/vue.ts)）。两者只差一件事：`injectService` 在 `setup` 里读一次，
之后容器里再怎么绑定/解绑它都不会知道——卸载后页面仍握着失效实例，看起来像「功能还在但每步都报错」。
`useService` 返回 `ComputedRef<T | undefined>`，订阅 `subscribeResolverChange()`，绑定一变就重算：

```ts
const service = useService(IOT_DEVICE_SERVICE_TOKEN) // ComputedRef<IotDeviceService | undefined>
// 模板里直接 `v-if="service"` 判在不在；脚本里是 `service.value?.xxx()`
```

它自带 `onScopeDispose` 退订，必须在组件 `setup` 或 `effectScope` 里调用。
模板里**不要**把结果收进普通对象再 `panels.service`：`<script setup>` 只解包顶层 ref，
对象里的 ref 恒为真，`v-if` 永远成立（详见 [`DetailWorkspacePanel/registry.ts`](../ui-kit/frontend/components/DetailWorkspacePanel/registry.ts) 的 `useWorkspacePanel`）。

## 宿主端口：唯一注册表，Cordis 只是投影

宿主能力（配置、会话、权限、字典、用户、缓存、视口、i18n、路由、请求、消息、图标渲染）
不再是「每个端口一套 `configureHostXxx()` setter」。**唯一的注册表是 Inversify 容器**：

```ts
import { HOST_DICT } from '@zjarlin/system-dict-ui/shared'

// 有 Cordis 的宿主（应用壳）：绑定随当前 Fiber 解绑，并按 token 名投影到 ctx.get()
root.di.bindInstance(HOST_DICT, { getDictOptions, getDictMap, loadDictOptions })

// 无 Cordis 的宿主（独立预览 / 截图夹具 / 验收脚本）：一个容器就是全部注册表
import { createHostContainer } from '@zjarlin/cordis-ext/container'
const di = createHostContainer()
di.bind(HOST_DICT, { getDictOptions })

// 页面图元沙箱：不引 Cordis、不引 Inversify，只装一份静态绑定表
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
installServiceResolver(createStaticResolver([[HOST_DICT, { getDictOptions }]]))
```

三处用的是同一个接缝（`ServiceResolver` = `{ getAll }`），所以同一进程里同一时刻只有一份
解析结果；包内 `resolveService(HOST_DICT)` 读到的永远是它。

| 入口 | 用途 | 依赖 |
|---|---|---|
| `@zjarlin/cordis-ext/frontend` | Cordis 宿主：`InversifyBridge`、`CompiletimePlugin`、`createDecoratedContainer()` | Cordis + Inversify |
| `@zjarlin/cordis-ext/container` | 无 Cordis 宿主：`createHostContainer()`（绑定即广播） | 仅 Inversify |
| `@zjarlin/cordis-ext/resolver` | 只读接缝：`resolveService` / `onResolverChange` / `createStaticResolver` | 零依赖 |

端口模块（如 `@ui-kit/host/dict`）只写「从容器取 → 维护 live binding」：

```ts
const current = () => resolveService(HOST_DICT) ?? fallback
let port = current()
onResolverChange(() => { port = current() })
```

因此绑定顺序无关、可替换、可解绑；不要为端口新增 `configureXxx()` 之类的模块级 setter，
也不要为同一个能力再建第二个注册表。
