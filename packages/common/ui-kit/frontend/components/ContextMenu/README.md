# ContextMenu

在指针位置弹出一组动作的右键菜单。纯展示件：它不认识「菜单」「权限」「路由」，
只接受条目列表并把点中的 `key` 回传 —— 谁打开菜单、点中后做什么，都由调用方决定。

```vue
<ContextMenu
  :visible="state.visible"
  :x="state.x"
  :y="state.y"
  :items="[
    { key: 'edit', label: '编辑', icon: 'ep:edit-pen' },
    { key: 'remove', label: '删除', icon: 'ep:delete', divided: true, danger: true }
  ]"
  @select="handleSelect"
  @close="state.visible = false"
/>
```

| prop      | 类型                | 默认  | 说明                                   |
| --------- | ------------------- | ----- | -------------------------------------- |
| `visible` | `boolean`           | 必填  | 由调用方持有，组件不自开门             |
| `x` / `y` | `number`            | 必填  | 指针坐标（`clientX` / `clientY`）       |
| `items`   | `ContextMenuItem[]` | 必填  | 条目：`key` / `label` / `icon` / `divided` / `danger` |

| 事件     | 载荷     | 说明                                    |
| -------- | -------- | --------------------------------------- |
| `select` | `string` | 点中的条目 `key`（Enter 等价于点击）     |
| `close`  | —        | 点遮罩、再次右键或按 Esc                |

## 行为约定

- **夹边**：先在指针处渲染一帧量真实宽高，再按视口夹回，贴右下角也不会溢出屏幕。
- **键盘**：打开时焦点落到第一条（关闭后还给原元素），方向键在条目间循环，Enter 选中，Esc 关闭。
- **不猜语义**：`divided` 只画分隔线，`danger` 只换文字色；「删除要不要二次确认」属于调用方。

## 形态

![右键菜单](./docs/context-menu.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-context-menu` 生成：真挂载组件、
真按 `visible` 打开，不是把菜单画上去的。
