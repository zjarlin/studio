# NavigationMenu

`NavigationMenu` 和 `MenuSearch` 是纯展示组件，消费同一份 `NavigationItem[]`，通过
`select(id)` 交给宿主导航。它们不读取权限 store、不导入宿主别名、不注册路由，也不创建应用壳。

```vue
<NavigationMenu :items="items" :active-id="activePath" @select="navigate">
  <template #icon="{ item }"><Icon v-if="item.icon" :icon="item.icon" /></template>
</NavigationMenu>

<MenuSearch
  :items="items"
  title="菜单搜索"
  placeholder="搜索菜单名称、路径或上级目录"
  empty-text="没有匹配的菜单"
  @select="navigate"
/>
```

从 `@ui-kit/components/navigation-menu` 引用；依赖已有的 Vue、Element Plus 与 Element Plus 图标。
`id` 是稳定且唯一的选择标识，宿主可使用解析好的完整路由或外链；`label` 是宿主翻译后的名称，
`children` 非空表示目录。宿主应先过滤隐藏或无权限节点，并决定单子项提升等路由策略。
搜索和侧栏使用相同数据源，搜索只返回叶子项，目录名称参与匹配。

| prop           | 类型                          | 默认       | 说明                         |
| -------------- | ----------------------------- | ---------- | ---------------------------- |
| `items`        | `NavigationItem[]`            | —          | 菜单树                       |
| `activeId`     | `string`                      | `''`       | 当前项                       |
| `mode`         | `'vertical' \| 'horizontal'`  | `vertical` | 方向                         |
| `collapsed`    | `boolean`                     | false      | 折叠（仅纵向）               |
| `uniqueOpened` | `boolean`                     | true       | 手风琴（仅纵向）             |
| `canDrag`      | `(item) => boolean`           | `() => false` | 是否可拖                   |
| `canDrop`      | `(move) => boolean`           | `() => false` | 是否可落                 |

| 事件          | 参数                    |
| ------------- | ----------------------- |
| `select`      | `id`                    |
| `contextmenu` | `(item, event)`         |
| `move`        | `{ source, target, position }` |

图标走 `icon` 插槽。每个节点还会透传一个 `data` 字段：组件不读取、不解释它，只在
`select` / `contextmenu` 时原样带回，宿主可放路由外的身份（例如菜单编号）。右键时组件
只阻止冒泡并 `emit('contextmenu', item, event)`，不预先取消浏览器行为；真正提供菜单的
消费方调用 `event.preventDefault()`，没有监听者、没有命令或没有权限时原生菜单照旧可用。
样式沿用 `--left-menu-*`、`--top-tool-height` 令牌，缺失时回落到
Element Plus 主题；不需要宿主 Sass 变量或原子 CSS 插件。

`MenuSearch` 每个布局只挂一个，同时提供常驻按钮与 `Ctrl/Cmd+K` 快捷键。弹窗支持输入过滤、
方向键、Enter、Esc 和无结果提示，卸载时移除快捷键监听。关键词属于临时找菜单状态，不写进
业务页面 URL。

快捷键只在**恰好一个**修饰键（`Ctrl` 或 `Cmd`）时命中，并让位给输入框 / 文本域 / `select` /
`contentEditable`、IME 组装中与长按重复：`Ctrl+Shift+K`、`Ctrl+Alt+K`、`Ctrl+Meta+K` 都不算命中。
窄屏（`max-width: 767.9px`，与移动壳同一断点）用 CSS 隐藏按钮但保留弹窗与快捷键监听；根节点
保持单元素，宿主透传的 `class` 才落得上。

后端仓库里的挂载点是**布局包** `@zjarlin/layout` 的 `LayoutHeaderContribution`（`id:
layout/menu-search`，`order: 90`，见 `packages/common/infra-ui/layout/frontend/shell/
MenuSearchHeader.vue`），不是业务页面 —— 换一个宿主也不用手抄一遍挂载代码。

回归命令（都在消费仓库根 / `ui` 下执行，`test:navigation` / `typecheck:navigation` /
`test:navigation:browser` 这三个脚本名**并不存在**）：

```bash
cd studio && bun run test:ui-kit          # 纯函数：tests/navigation-search.test.mjs
cd ui && bun run test:catalog             # 组件源码断言（vitest）
cd ui && bun run typecheck                # vue-tsc
cd ui && MENU_ADMIN_E2E_URL=http://127.0.0.1:<端口> \
  bun run test:menu-admin:browser         # 真实浏览器：按钮位置、Cmd+K、过滤、跳转、空态
```

## 拖拽排序

纵向展开菜单可传入 `canDrag(item)`、`canDrop({ source, target, position })` 并监听 `move`。
`position` 为 `before` / `after`，鼠标所在标题行的上下半区决定插入位置，蓝线提示落点。
默认关闭；组件不修改 `items`，保存与刷新由宿主处理，折叠或横向菜单不启用拖拽。

## 形态

![NavigationMenu](./docs/navigation-menu.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-navigation-menu` 生成（多级目录 + 当前项高亮 + `#icon` 插槽）。
