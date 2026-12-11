# ui-theme

通用 UI 的样式聚合与设计令牌。宿主只引 `theme.css`，顺序固定为 Element Plus 基座、令牌、元素重置、组件变量、应用壳与页面骨架。

```ts
import '@zjarlin/ui-theme/theme.css'
```

`shell.css` 的唯一实现属于 `@zjarlin/layout/styles/shell.css`，由聚合入口在组件变量之后引入。业务页面的局部样式继续留在组件自己的 `<style scoped>`。
