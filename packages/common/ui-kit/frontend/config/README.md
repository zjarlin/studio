# 应用壳配置

`@zjarlin/ui-kit/config/application` 的 `createShellConfiguration(build)` 统一负责应用配置、个人偏好、主题投影和资源地址。
宿主通过 `readBuildConfiguration(import.meta.env)` 合并构建覆盖与 `public/runtime-config.js` 的公开启动值，将返回对象注入 `installHostPorts`，再在创建 Vue 应用前 `await initializeConfigurationCenter()`。

构建期身份不可被服务端覆盖；运行期白名单、登录嵌套归一化和请求失败语义复用 `@zjarlin/config-center`。
偏好按 `admin-shell:<appId>:settings:v1:<identity>` 隔离。存储失败保留内存状态并设置 `settingsSaveState='error'`，不吞错误。
每个工厂实例持有自己的配置和 watcher，不在模块求值时发请求。初始化 Promise 单飞；HMR 或应用卸载时调用返回的 `dispose()` 停止监听。

设置中心是 Cordis 的内置先行插件：它在 Vue 应用创建前完成运行期配置和当前用户偏好加载，
业务插件通过 `CustomConfig<T>` 注册自己的命名空间。设置中心把基础设置与所有已注册/待注册的
插件配置合并成一份 JSON 快照，宿主再通过偏好端口序列化到后台；插件不直接访问 `localStorage`
或用户偏好接口。

```ts
const configuration = createShellConfiguration(readBuildConfiguration(import.meta.env))
installHostPorts({ config: configuration, /* 其余宿主端口 */ })
await configuration.initializeConfigurationCenter()
```

在消费宿主根目录、182 构建机执行：

```bash
node --test studio/packages/common/ui-kit/frontend/config/application.test.mjs
cd ui && npm run test:runtime-config:browser
```

主题只在初始化完成或偏好变动时写 document；浏览器验收必须使用本轮构建产物。

## 插件配置

业务插件用 `CustomConfig<T>` 声明自己的设置命名空间，不直接读写 `localStorage` 或偏好接口：

```ts
import { registerCustomConfig } from '@ui-kit/config/application'

const config = registerCustomConfig(ctx, {
  id: 'scada.canvas',
  defaults: { grid: true, density: 'comfortable' },
  normalize: (raw, fallback) => ({
    grid: typeof raw === 'object' && raw !== null && 'grid' in raw
      ? Boolean(raw.grid)
      : fallback.grid,
    density: typeof raw === 'object' && raw !== null && raw.density === 'compact'
      ? 'compact'
      : fallback.density,
  }),
})
```

注册动作挂在当前 Cordis Fiber 上；插件卸载会自动注销命名空间。配置中心可能早于插件加载，
因此远端 `custom` 快照会先暂存，插件注册后再按自己的归一化规则接管。
