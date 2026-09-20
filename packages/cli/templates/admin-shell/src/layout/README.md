# 应用壳

`AdminLayout.vue` 提供经典暗侧栏、工具条、面包屑、多页签和响应式内容区。`Logo.vue` 从应用设置读取名称与图标；`SettingsDrawer.vue` 修改共享偏好。主题变量集中于 `../styles/theme.css`。

页面可使用 `inject<() => void>('openSettings')` 打开设置。导航元数据由 `../router.ts` 随页面文件装配，布局不拥有任何业务菜单或后端账号依赖。
