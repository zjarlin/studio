# Backtop

回到顶部。只是把 `ElBacktop` 绑到**应用壳自己的滚动容器**上，宿主不用在每个页面重算 `target`。

```vue
<Backtop />
```

Element Plus 的 `ElBacktop` 默认监听 `window`，但应用壳把内容区放在 `.el-scrollbar__wrap`
里滚，`window` 永远不滚 —— 不指定 `target` 的结果是按钮出现了、点了没反应。这里按设计系统的
命名空间拼出选择器（`.{namespace}-layout-content-scrollbar .el-scrollbar__wrap`），换壳或换
命名空间时自动跟着变，不写死 class。

无 props、无事件、无插槽。图标、距离、动画时长都走 Element Plus 的默认值；需要改就包一层
`ElBacktop`，不为个别页面的偏好在这个组件上开口子。

## 形态

![Backtop](./docs/backtop.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-backtop` 生成：造出
`.v-layout-content-scrollbar .el-scrollbar__wrap` 结构并**真滚一次**（`scrollTop` + 派发 `scroll`
事件，只改 `scrollTop` 不派发事件浮标不会出现），内容是离线占位文本，不连后端。
