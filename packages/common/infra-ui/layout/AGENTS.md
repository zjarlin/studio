# layout Agent 使用指南

- 本包现在只保留布局扩展点 token 契约；壳实现、侧栏、顶栏、页签、设置抽屉与布局样式属于 `std-studio` 底座。
- 修改布局壳请改 `packages/plugin-foundation/std-studio/frontend/plugins/layout/`，不要在本包恢复第二套实现。
- `@zjarlin/layout` 的导出只允许扩展点契约、`./shared`（`MENU_ITEMS` / `OPEN_SETTINGS` / `HOST_LAYOUT_PLUGINS`）；旧功能包依赖这些 token 注册贡献。
- 验证：`bun run test:layout`（由 std-studio 布局测试承载）、`bun run test:feature-package`、`bun run test:frontend-architecture`。
