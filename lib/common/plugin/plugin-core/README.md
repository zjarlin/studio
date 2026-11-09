# 插件化
通用插件标识、启用状态、依赖排序、清单契约与前端组装内核，不依赖具体宿主框架。
Maven 坐标：`site.addzero:plugin`

## JVM 侧

- `Plugin`：只描述插件元信息和依赖顺序，适用于运行时能力扩展。
- `InstallablePlugin<T>`：在 `Plugin` 基础上增加宿主安装行为，适用于 Ktor starter、Controller 等安装型扩展。
- `resolveEnabledPluginOrder()`：过滤禁用插件后按依赖和顺序稳定解析，重复标识、缺失依赖和循环依赖会立即失败。
- `PluginManifest`：功能插件的唯一交付描述，声明运行时档位、热更新策略、依赖、权限码与资产。
- `validateManifests()`：校验必填字段、运行时与热更新的组合约束、依赖缺失、依赖环以及 `kind + key` 资产冲突，返回中文错误列表。
- `PluginCatalog`：装载、按种类定位资产、计算并应用热更新计划；校验失败时目录保持原状，不产生半更新状态。

宿主消费方式：把插件清单交给 `PluginCatalog`，按 `PluginAssetKind` 取用资产自行装配；内核不认识业务语义，
也不执行插件声明的脚本字符串。

## 前端侧

`ui/` 是与 JVM 侧一一对应的前端半边：注册与热更新、资产解析、页面组装、槽位贡献与清单校验。
入口与约定见 `ui/README.md`。

```bash
node --test lib/common/plugin/plugin-core/ui/src/*.test.mjs
```

前端内核是纯 ESM，不依赖 Vue、构建工具或宿主状态；组件解析与渲染由宿主负责。
