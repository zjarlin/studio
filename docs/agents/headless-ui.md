# 无头组件库（**无头 UI**）的完整规则

- 整仓前端**只用无头组件库 `@zjarlin/ui-overlay`**：组件一律 `Ui*`（`UiButton`、`UiDialog`、`UiDrawer`…），皮肤由 `useUiSkin` / `UiSkinRegistry` 注入，视觉实现住 `@zjarlin/ui-overlay-adapter-*` 适配包（Element Plus 适配在 `ui-overlay-adapter-element-plus`，只在适配层内 `import 'element-plus'`；Blender/BUI 适配及其内置控件在 `ui-overlay-adapter-blender`）。壳直接装配两套适配器，因此设置页无需等待业务插件即可全局切换。
- 业务包、公共包、插件里**不得** `import … from 'element-plus'` / `@element-plus/icons-vue`，不得直接引用 BUI 视觉组件；现有 `El*`、`Bui*` 组件名一律迁移成 `Ui*`，不保留 `El*`/`Bui*` 导出别名、不新增 `ElButton = BuiButton` 这类兼容导出。
- 无头契约里不出现某个视觉库的私有 prop；差异在适配层转译（见 `ui-overlay-adapter-element-plus` 的 `appendTo` → `appendToBody`）。
- 禁用「兼容旧名/平滑迁移/双轨共存」的理由保留旧名：改名即全量改、删旧名删旧导出。
- 新增控件先看 `@zjarlin/ui-overlay` 有没有 `Ui*` 契约；没有就加契约 + 适配皮肤，不另起一套视觉组件库。


