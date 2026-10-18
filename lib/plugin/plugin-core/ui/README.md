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

## 界面槽位（slots）

槽位是壳与插件之间的**扩展点契约**：壳暴露位置，插件用 `panel` 资产声明自己贡献到哪个位置。
壳不硬编码「页签栏右侧有哪些按钮」，内核只做确定性的收集与排序，认识槽位名、不认识放进来的组件。

### 内核暴露的槽位

| 槽位常量 | 槽位名 | 位置 | 渲染宿主 |
|---|---|---|---|
| `SLOT_TAGS_VIEW_TOOLS` | `tags-view.tools` | 页签栏（顶栏下方那一条）最右侧的工具区，在「页签栏工具按钮」之前、`PageMetadataEntry` 之前 | `layout/components/TagsView/src/TagsView.vue` |

当前内核**只暴露这一个槽位**。新增槽位时在本文件登记，并在消费点保留同名的 `SLOT_*` 常量导出。

### 槽位位置示意

![页签栏工具区槽位（红框为槽位落点）](../../../../../docs/assets/slots/tags-view-bar-annotated.png)

上图（真实界面截图，`docs/assets/slots/tags-view-bar.png`）中：

- 上半部分是顶栏（面包屑、项目选择、下载桌面端、全屏、用户头像），**不是槽位**；
- 下半部分是页签栏：左侧是已打开的页签，**右端那组图标按钮就是 `tags-view.tools` 槽位的落点**；
- 插件贡献的面板按 `order` 从小到大**从右往左依次插入**该区域。

### 贡献一个槽位面板

在插件清单里加一条 `panel` 资产：

```json
{
  "kind": "panel",
  "key": "panel.my-entry",
  "revision": "panel-my-entry",
  "payload": {
    "slot": "tags-view.tools",
    "component": "generated/MyPluginEntry/index",
    "title": "我的入口",
    "permission": ["my:feature:access"],
    "order": 20
  }
}
```

字段语义：

| 字段 | 必填 | 说明 |
|---|---|---|
| `slot` | 是 | 槽位名，必须取自本文件的槽位表 |
| `component` | 是 | 组件路径，由宿主 `resolvePageComponent` 解析（glob 根为 `src/views` 与可复用页面包） |
| `title` | 否 | 显示名，供诊断与无障碍使用 |
| `permission` | 否 | 权限码数组；宿主按当前用户权限过滤 |
| `order` | 否 | 排序值，缺省 100；同值按面板 `key` 升序 |

### 已装载插件当前占用情况

| 插件 | 槽位 | 面板 key | 组件 | 权限 | order |
|---|---|---|---|---|---|
| `page-designer` | `tags-view.tools` | `panel.page-designer-entry` | `scada/page-designer-entry/index` | `scada:engineering:access` | 10 |

`page-designer` 没有菜单，它是内核元能力（拖拽搭建页面）的实现者，所以它的面板由内核自己装配在
`apps/iot-platform/ui/src/kernel/pages.mjs` 的 `pageDesignerPanels()` 里，而不是写在业务清单里。
13 个业务插件目前**都没有贡献槽位**。

### 校验与诊断

```js
import { declaredSlots, slotContributions } from './src/slots.mjs'

declaredSlots()                  // 当前已声明的全部槽位名
slotContributions('tags-view.tools')  // 该槽位的贡献，已按 order 排序
```

- 面板缺 `slot` 或 `component` 时不会被任何槽位解析到（静默不显示），因此新增后务必核对一次
  `slotContributions(<槽位名>)` 的返回里出现了自己的 `key`。
- `kind + key` 全局唯一：同一面板 key 被两个插件声明会被内核拒绝。
- 热更新：面板随插件修订号变化生效，`subscribeKernel` 会通知壳重新取用（`TagsView.vue` 即依赖该订阅）。

## 验证

```bash
node --test studio/lib/plugin/plugin-core/ui/src/*.test.mjs
```
