# 详情面板注册

生成器的 `CUSTOM_PANEL` 页签通过 `componentKey` 查找宿主注册组件。应用启动前调用 `registerWorkspacePanel(key, loader)`；组件接收 `owner: {modelCode,id}`、`record`，发出 `refresh` 时重新加载根对象。ID 保留字符串精度。未注册组件显示明确错误，元数据不能指定任意源码路径。

注册表可接收第三个参数作为固定组件 props。面板可暴露 `beforeLeave(): Promise<boolean>`，生成工作台在切页或关闭前调用；返回 false 保留当前内容。注册键仍只能来自本地受控注册表。

```ts
import { registerWorkspacePanel } from '@ui-kit/components/DetailWorkspacePanel/registry'

registerWorkspacePanel('device-basic', () => import('./DeviceBasicPanel.vue'))
```

`owner` / `record` 原样透传，面板发 `refresh` 时由工作台重新加载根对象。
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
