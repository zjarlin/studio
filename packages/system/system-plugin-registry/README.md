# 运行期插件注册表

这是 `@zjarlin/plugin-market` 的可选后端持久化适配器。装入宿主后，市场启动时读取
`runtime_plugin`，安装或卸载成功后通过 `/system/runtime-plugin` 写回；没有装入时市场
保持纯内存行为。

- [使用指南](./AGENTS.md)
- [共享契约](./shared/index.ts)
- [Controller](./backend/controller/plugin-registry-controller.ts)
