# layout 契约

本包只保留布局扩展点契约（`LayoutHeaderContribution`、`SettingsTabContribution`、`LayoutOverlayContribution` 等 token），供旧功能包继续注册贡献。

**壳与页面布局实现已合入 `std-studio` 底座**：`studio/packages/plugin-foundation/std-studio/frontend/plugins/layout/`。当前运行底座不再依赖 `@zjarlin/layout`，不要再在 `@zjarlin/layout` 中新增或修改壳组件。

```ts
import { LayoutHeaderContribution } from '@zjarlin/layout'
import { OPEN_SETTINGS } from '@zjarlin/layout/shared'
```

## 给右上角加一个组件

- 运行底座（`std-studio`）：插件在自己的 `apply` 里向 `std:layout` 注册
  `{ slot: 'header', id, title, component }`，`ShellHeader` 会把它渲染在头像左侧。
  插件市场入口（`frontend/plugins/marketplace`）就是这么贡献右上角图标的。
- 旧宿主功能包：实现 `LayoutHeaderContribution`（`@zjarlin/ui-ports/host` 的
  `HeaderContribution` 同引用别名），再用 `ctx.di.contribute(LayoutHeaderContribution, contribution)`
  注册。壳实现不在这里，不要再往 `@zjarlin/layout` 里加组件。
