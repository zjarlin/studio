# 详情面板注册

生成器的 `CUSTOM_PANEL` 页签通过 `componentKey` 查找宿主贡献的面板。贡献方继承
`WorkspacePanelContribution` 并 `ctx.di.contribute()` 进容器；组件接收 `owner: {modelCode,id}`、
`record`，发出 `refresh` 时重新加载根对象。ID 保留字符串精度。未贡献的 key 显示明确错误，
元数据不能指定任意源码路径。

```ts
import {
  WorkspacePanelContribution
} from '@ui-kit/components/high-level/detail-workspace-panel/registry'

class DeviceBasicPanelContribution extends WorkspacePanelContribution {
  readonly id = 'device-basic'
  readonly loader = () => import('./DeviceBasicPanel.vue')
}

ctx.di.contribute(WorkspacePanelContribution, new DeviceBasicPanelContribution())
```

`props` 作为固定组件 props 透传（装配包用它传 `section`）。面板可暴露
`beforeLeave(): Promise<boolean>`，生成工作台在切页或关闭前调用；返回 false 保留当前内容。
贡献的 id 仍只能来自本地受控常量。

## 面板与工具都属于「别的包」，而且只是容器里的多绑定

页面本身不认识装配、遥测这些页签，也不认识「组件库」按钮 —— 它们由**别的功能包**在装载时
贡献、卸载时摘除。这样「市场里卸掉装配包」才能真的让页签消失，而不是留一排点开是空白的标签页。

两条 token 与 `@zjarlin/layout` 的扩展点完全同构（`Contribution` 的 `id` / `order` 同一套规则）：

| API | 用途 |
| --- | --- |
| `WorkspacePanelContribution` | 贡献点 token：`id` + `loader` + 可选 `props` |
| `WorkspaceToolContribution` | 贡献点 token：`id` + `title` + `loader`，`order` 决定按钮次序 |
| `useWorkspacePanel(key)` → `ComputedRef<boolean>` | 这个页签在不在（容器里有没有这条绑定） |
| `useWorkspacePanels()` / `useWorkspaceTools()` | 全部实现，`ComputedRef`，已按 `order` 升序 |

```ts
// 提供方（如 iot-assembly）：contribute 挂在调用方 Fiber 上，卸载即摘除
ctx.di.contribute(WorkspacePanelContribution, new AssemblyPanelContribution('iot.assembly.models'))
ctx.di.contribute(WorkspaceToolContribution, new ComponentLibraryToolContribution())
```

没有第二个注册表对象，也没有 `revision` 版本号要手工 `bump()`：装卸语义就是 Fiber 的装载与
释放，Vue 侧由 `useAll()` 订阅容器变化。无 Cordis 的夹具（截图 / 独立预览）用
`createHostContainer()` 的同名 `contribute()`，语义逐条一致。

```vue
<!-- 页面（如 iot-device 的 DeviceDetail）：只查表，不 import 提供方 -->
<script setup lang="ts">
// 每个页签一个**顶层** const：`<script setup>` 只解包顶层 ref。
const modelsPanel = useWorkspacePanel('iot.assembly.models')
const tools = useWorkspaceTools()
</script>
<template>
  <el-tab-pane v-if="modelsPanel" label="模型" />
  <component :is="tool.component" v-for="tool in tools" :key="tool.key" />
</template>
```

⚠️ **不要**写成 `const panels = { models: useWorkspacePanel('...') }` 再 `v-if="panels.models"`：
`<script setup>` 不会递归解包对象里的 ref，那个 `ComputedRef` 对象恒为真，页签就再也消失不了。
（真实缺陷：装配包卸掉后七个页签仍在，点进去全空。）

⚠️ 贡献 id 仍是本地受控常量，不接收外部输入的源码路径；同一 token 内 `id` 重复会抛错，
所以「宿主 `main.ts` 手动贡献一次 + 市场 `apply()` 再贡献一次」这种双重注册是错误配置，
不是容错场景（真实踩过：一次性从顶部额外调了一次 `installAssemblyPanels()`）。

`defineAsyncComponent` 只认**模块命名空间**（带 `__esModule` 或 `Symbol.toStringTag === 'Module'`）：
loader 必须返回 `import()` 的结果，手工写 `async () => ({ default: Panel })` 会被整个当成组件，
渲染成空白 —— 工具与测试造假数据时要造同样形状的对象。

| prop       | 类型                              | 默认 | 说明                 |
| ---------- | --------------------------------- | ---- | -------------------- |
| `panelKey` | `string`                          | —    | 注册键               |
| `owner`    | `{ modelCode: string; id: string \| number }` | — | 归属对象 |
| `record`   | `record`                          | `{}` | 记录                 |

## 形态

![DetailWorkspacePanel](./docs/detail-workspace-panel.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-detail-workspace` 生成（注册一个最小面板，
证明 `owner` / `record` 是真接线）。
