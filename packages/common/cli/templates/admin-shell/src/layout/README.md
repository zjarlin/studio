# 应用壳

壳按「一个文件只表达一件事」拆开，`AdminLayout.vue` 只做装配：

| 文件 | 职责 |
| --- | --- |
| `AdminLayout.vue` | 装配：导航数据、页签状态、缓存 key、`openSettings` 注入、KeepAlive、把四块拼起来 |
| `ShellSidebar.vue` | 侧栏：Logo + `NavigationMenu`，只渲染，跳转/排序由上层 emit |
| `ShellHeader.vue` | 顶栏：折叠按钮 + 面包屑 + 租户 / 主题 / 全屏 / 设置 / 页面助手 / 头像 |
| `ShellFooter.vue` | 页脚：`footer · © 年份 站点名` |
| `useShellLayout.ts` | 折叠 / 移动端抽屉 / 全屏状态与三个监听器（组件不各自 addEventListener） |
| `TagsView.vue` | 页签条（独立的 DOM 结构与滚动逻辑，保持单独文件） |
| `SettingsDrawer.vue` | 设置抽屉（表单较长，保持单独文件） |

样式归属：设计的令牌与页面骨架在 `@zjarlin/ui-kit` 的 `src/styles/`（`tokens` / `base` / `element` / `shell` / `page`），聚合入口是 `@ui-kit/styles/theme.css`；`shell.css` 里的类名只允许壳组件产出，业务页面用 `page.css` 的公共类或自己的 `<style scoped>`。

`Logo.vue` 从应用设置读取名称与图标。`LogoPicker.vue` 支持选择本机 SVG、PNG、JPEG、WebP、ICO 图标并预览、恢复默认；图标校验/解码的唯一实现在 `@ui-kit/utils/logoFile`（1 MB 大小限制、读取与解码），校验失败保留原图。图片使用 data URL 随个人偏好保存，刷新后继续可用。`AppIcon.vue` 为左上图标与设置预览共用默认图标回退；`config.ts` 的 `settingsSaveState` 将存储失败展示为当前页面临时生效。

页面可使用 `inject<() => void>('openSettings')` 打开设置。导航元数据由宿主路由随页面文件装配，布局不拥有任何业务菜单或后端账号依赖。

布局沿用「单列可折叠暗侧栏 + 顶栏 + 页签」，不是 `ui-convention` 里的「导航导轨 + 树」两栏形态：本仓一级域名数量少、层级不超过 3 级，折叠后靠悬浮子菜单即可覆盖；换形态会改动全部宿主与模板，且与既有站点的视觉基线不一致。

`AdminLayout.vue` 提供经典暗侧栏、工具条、面包屑、多页签和响应式内容区，顶部工具条提供设置入口。`Logo.vue` 从应用设置读取名称与图标；`SettingsDrawer.vue` 修改共享偏好。主题样式来自 `@zjarlin/ui-kit` 的 `styles/theme.css`（聚合 `tokens/base/element/shell/page` 五个文件），本应用不再持有副本。

`LogoPicker.vue` 支持选择本机 SVG、PNG、JPEG、WebP、ICO 图标并预览、恢复默认；图标校验/解码的唯一实现在 `@ui-kit/utils/logoFile`（1 MB 大小限制、读取与解码），校验失败保留原图。图片使用 data URL 随个人偏好保存，刷新后继续可用。`AppIcon.vue` 为左上图标与设置预览共用默认图标回退；`config.ts` 的 `settingsSaveState` 将存储失败展示为当前页面临时生效。

页面可使用 `inject<() => void>('openSettings')` 打开设置。导航元数据由 `../router.ts` 随页面文件装配，布局不拥有任何业务菜单或后端账号依赖。

## 多页签与页面缓存

页签身份是 `route.path`（`pageTabs.mjs` 的 `tabKeyOf`），不是 `route.fullPath`：同一个页面里的 query 变化（组态工作台的 `tool` / `view` / `dash`）只更新该页签的落点，不新开页签。`upsertTab / withPinnedHome / applyTabCommand / closeTab` 都是纯函数，`pageTabs.test.mjs` 覆盖。

`KeepAlive` 的缓存 key 同样按页面身份算（`cacheKeyOf`），**不能**用 `fullPath`：组态工作台每切一次工具就换一个 `fullPath`，会在 `KeepAlive` 里堆出多个同名实例，每个实例各持一份 `tool` / 选中画面，路由一变它们全部 `onActivated`，各自把「自己那份」写回 URL，形成乒乓（点一下「大屏」会连着在 `drawing → dashboards → workshop` 之间跳）。

页面若确实以 query 区分「另一条记录」（典型是同类目下的不同详情，例如 `?id=`），在组件里声明即可：

```ts
defineOptions({ name: 'InfraJobLog', cacheQueryKeys: ['id'] })
```

也可以在路由 `meta.cacheQuery` 里声明（优先级更高）。默认不声明 = query 完全不参与缓存身份。路由名同样参与 key，且 `not-found` / `login` 不入缓存 —— 菜单路由是异步装配的，首帧可能先命中兜底路由，与真实页面同 path。
