# 应用壳

`AdminLayout.vue` 提供经典暗侧栏、工具条、面包屑、多页签和响应式内容区，顶部工具条提供设置入口。`Logo.vue` 从应用设置读取名称与图标；`SettingsDrawer.vue` 修改共享偏好。主题变量集中于 `../styles/theme.css`。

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
