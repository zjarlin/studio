# dev 下的「在编辑器打开」：接管官方检查器

> 从包根 `AGENTS.md` 迁出。

dev 由 `vite-plugin-vue-devtools` 提供服务，但它的元素检查器（`__VUE_INSPECTOR__`）请求
`<dev server>/__open-in-editor`——**由跑 vite 的那台机器**拉起编辑器（不是浏览器所在的电脑）。
官方无配置可换（`launchEditor` 只选编辑器命令），所以这里换成浏览器侧协议跳转。

`installDevTools({ editorLink, viteBase })` 在 dev 下自动调用
`element-picker` 的 `installInspectorEditorBridge()`：保留悬停高亮与点选取位置，只把最后一步换成
浏览器侧的编辑器协议深链。两个注意点：

- 这段**不受 `enabled` 影响**：官方检查器在 dev 本来就对所有人生效，我们只是换掉它的最后一步。
- `viteBase` 用来把官方的 `src/x.vue`（相对 dev server 启动目录）换算成仓库相对的 `ui/src/x.vue`。
  空串表示路径已经是仓库相对路径，不再加前缀。
  换算不靠猜，见 `repoRelativeFromInspector()` 与 `element-picker/tests/editor-target.test.ts`。
