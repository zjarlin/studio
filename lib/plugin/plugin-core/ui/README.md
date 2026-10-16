# 插件内核前端半边

与 JVM 侧 `PluginManifest` / `PluginCatalog` 一一对应的前端内核：装载插件、解析资产、组装页面与路由。
内核只做组装与校验，不认识业务语义，也不执行插件提供的字符串脚本。

## 入口

- `src/registry.mjs`：注册、热更新（`applyPluginSet`）、资产解析与订阅。
- `src/branding.mjs`：主题变量、左上角文案与 Logo 的确定性合并，含兜底品牌。
- `src/assemble.mjs`：控件目录、页面组装、页面与菜单资产统一投影成路由入口。
- `src/validate.mjs`：清单与资产归属校验，返回中文错误列表。
- `src/contract.d.mts`：类型定义。

## 约定

- 清单按当前菜单粒度划分插件；故障上报与维修任务合并为 `fault-repair` 一个插件。
- `kind + key` 全局唯一，同一资产由两个插件声明即注册失败。
- `revision` 变化代表需要热更新；同修订号重复注册视为无变更。
- 校验失败时目录保持原状，不产生半更新状态。

## 验证

```bash
node --test studio/lib/plugin/plugin-core/ui/src/*.test.mjs
```
