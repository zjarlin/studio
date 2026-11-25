# 详情面板注册

生成器的 `CUSTOM_PANEL` 页签通过 `componentKey` 查找宿主注册组件。应用启动前调用 `registerWorkspacePanel(key, loader)`；组件接收 `owner: {modelCode,id}`、`record`，发出 `refresh` 时重新加载根对象。ID 保留字符串精度。未注册组件显示明确错误，元数据不能指定任意源码路径。

注册表可接收第三个参数作为固定组件 props。面板可暴露 `beforeLeave(): Promise<boolean>`，生成工作台在切页或关闭前调用；返回 false 保留当前内容。注册键仍只能来自本地受控注册表。

```ts
import { registerWorkspacePanel } from '@ui-kit/components/high-level/DetailWorkspacePanel/registry'

registerWorkspacePanel('device-basic', () => import('./DeviceBasicPanel.vue'))
```

`owner` / `record` 原样透传，面板发 `refresh` 时由工作台重新加载根对象。

## 注册表是运行时的：面板与工具都属于「别的包」

页面本身不认识装配、遥测这些页签，也不认识「组件库」按钮 —— 它们由**别的功能包**在装载时注册、
卸载时撤销。这样「市场里卸掉装配包」才能真的让页签消失，而不是留一排点开是空白的标签页。

| API | 用途 |
| --- | --- |
| `registerWorkspacePanel(key, loader, props?)` | 注册一个页签，返回撤销函数 |
| `useWorkspacePanel(key)` → `ComputedRef<boolean>` | 这个页签当前在不在，随注册表变化重算 |
| `registerWorkspaceTool(key, { title, order?, loader })` | 注册页面头部的工具按钮，返回撤销函数 |
| `useWorkspaceTools()` → `ComputedRef<readonly Tool[]>` | 当前工具，按 `order` 升序 |

```ts
// 提供方（如 iot-assembly）：注册，返回的清理函数交给 Cordis 的 ctx.effect
const disposers = [
  registerWorkspacePanel('iot.assembly.models', () => import('./ModelPanel.vue')),
  registerWorkspaceTool('iot.assembly.component-library', {
    title: '组件库', order: 60, loader: () => import('./ComponentLibraryTool.vue'),
  }),
]
return () => disposers.reverse().forEach((dispose) => dispose())
```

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

⚠️ 注册键仍是本地受控的字符串常量，不接收外部输入的源码路径；同一个 key 重复注册会抛错，
所以「宿主 `main.ts` 手动调一次 + 市场 `apply()` 再调一次」这种双重注册是错误配置，不是容错场景。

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
