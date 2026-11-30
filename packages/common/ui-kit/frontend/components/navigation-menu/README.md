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
`preventDefault` 并 `emit('contextmenu', item, event)`，具体菜单项由宿主决定；没有监听者时
浏览器默认菜单照旧。样式沿用 `--left-menu-*`、`--top-tool-height` 令牌，缺失时回落到
Element Plus 主题；不需要宿主 Sass 变量或原子 CSS 插件。

`MenuSearch` 每个布局只挂一个，同时提供常驻按钮与 `Ctrl/Cmd+K` 快捷键。弹窗支持输入过滤、
方向键、Enter、Esc 和无结果提示，卸载时移除快捷键监听。关键词属于临时找菜单状态，不写进
业务页面 URL。

在消费仓库根执行 `bun run test:navigation`、`bun run typecheck:navigation`；浏览器回归运行
`MENU_E2E_URL=http://127.0.0.1:<端口> bun run test:navigation:browser`，使用隔离权限与接口夹具，
不需要真实账号。

## 拖拽排序

纵向展开菜单可传入 `canDrag(item)`、`canDrop({ source, target, position })` 并监听 `move`。
`position` 为 `before` / `after`，鼠标所在标题行的上下半区决定插入位置，蓝线提示落点。
默认关闭；组件不修改 `items`，保存与刷新由宿主处理，折叠或横向菜单不启用拖拽。

## 形态

![NavigationMenu](./docs/navigation-menu.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-navigation-menu` 生成（多级目录 + 当前项高亮 + `#icon` 插槽）。
