# 插件化
通用插件标识、启用状态、依赖排序与安装契约，不依赖具体宿主框架。
Maven 坐标：`site.addzero:plugin`
- `Plugin`：只描述插件元信息和依赖顺序，适用于运行时能力扩展。
- `InstallablePlugin<T>`：在 `Plugin` 基础上增加宿主安装行为，适用于 Ktor starter、Controller 等安装型扩展。
- `resolveEnabledPluginOrder()`：过滤禁用插件后按依赖和顺序稳定解析，重复标识、缺失依赖和循环依赖会立即失败。
