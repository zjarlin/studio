# UiIconTextButton

无头图标文字按钮：图标 + 文字的 `UiButton`。只把 `icon` 交给 `UiButton`，其余属性、事件与默认插槽原样透传，视觉由当前 UI 皮肤决定。

```vue
<UiIconTextButton :icon="Plus" text size="small" @click="create">新增</UiIconTextButton>
```

| prop   | 类型                  | 默认 | 说明     |
| ------ | --------------------- | ---- | -------- |
| `icon` | `Component \| string` | —    | 按钮图标 |

其余属性（`size`、`type`、`text`、`plain`、`disabled`、`loading`、`title`、`aria-*`、`@click` 等）原样透传给 `UiButton`。

没有截图：无头组件本身不产出像素，外观跟随当前皮肤。
