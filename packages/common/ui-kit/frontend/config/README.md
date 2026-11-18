# 应用壳配置

`@zjarlin/ui-kit/config/application` 的 `createShellConfiguration(build)` 统一负责应用配置、个人偏好、主题投影和资源地址。
宿主通过 `readBuildConfiguration(import.meta.env)` 提供构建期身份和地址，将返回对象注入 `installHostPorts`，再在创建 Vue 应用前 `await initializeConfigurationCenter()`。

构建期身份不可被服务端覆盖；运行期白名单、登录嵌套归一化和请求失败语义复用 `@zjarlin/config-center`。
偏好按 `admin-shell:<appId>:settings:v1` 隔离。存储失败保留内存状态并设置 `settingsSaveState='error'`，不吞错误。
每个工厂实例持有自己的配置和 watcher，不在模块求值时发请求。初始化 Promise 单飞；HMR 或应用卸载时调用返回的 `dispose()` 停止监听。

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
