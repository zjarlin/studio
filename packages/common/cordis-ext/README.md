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

`get` 遇到多个绑定会抛 Inversify 的歧义错误；`getAll` 没有绑定时返回 `[]`，适合直接作为前端目录或下拉框数据源。

编译期宿主能力统一继承 `CompiletimePlugin`，用 `@Single(CompiletimePlugin)` 注解注册；
组合根只执行一次 `getAll(CompiletimePlugin)`，`resolveCompiletimePluginOrder()` 按
`dependsOn` 拓扑排序后调用每个插件的 `apply()`。插件契约位于
`@zjarlin/cordis-ext/frontend`，业务包可以直接复用，不要在宿主另定义同名基类。

接口 token 使用 `Symbol.for("业务服务名")` 时，桥接层会自动把 symbol key 作为 Cordis 服务名；特殊名称才在实现类上声明可选的
`static provide`。桥接层用 `getAll` 遍历所有注解 provider，统一调用 `ctx.provide`，并让同一个 Inversify 实例继续承担生命周期。

Vue 页面通过 `@zjarlin/cordis-ext/frontend/vue` 的 `injectService(token)` 解析服务。没有
resolver 或没有绑定时返回 `undefined`，页面可以按可选能力处理；同一个 token 有多个绑定时抛出配置错误，避免静默使用错误实现。Vue 应用只注册一次通用 resolver，业务服务必须通过 `@Component` / `@Single` 装饰器进入 DI 容器，不要为每个服务调用 `app.provide()`。
