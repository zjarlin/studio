# ui-theme

通用 UI 的样式聚合与设计令牌。宿主只引 `theme.css`，顺序固定为 Element Plus 基座、令牌、元素重置、组件变量与页面骨架。

```ts
import '@zjarlin/ui-theme/theme.css'
```

应用壳样式（侧栏、顶栏、页签、壳级浮层等）的唯一实现归 `std-studio` 底座：
`packages/plugin-foundation/std-studio/frontend/shell.css` 与
`frontend/plugins/layout/styles/components.css`。本包不保留第二份壳样式；业务页面的局部样式继续留在组件自己的 `<style scoped>`。
