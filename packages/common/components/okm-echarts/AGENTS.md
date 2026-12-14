# OkmEcharts 维护约束

## 用途与边界

通用 ECharts 容器，只接收 `option`；不绑业务数据源、主题、请求或宿主状态。图表语义由调用方决定，本包只做渲染与生命周期管理。

## 真实入口

- 组件源码：[frontend/OkmEcharts.vue](./frontend/OkmEcharts.vue)
- 包出口：[frontend/index.ts](./frontend/index.ts)
- 运行依赖：`vue` 与 `echarts`，声明在 `package.json` 的 `peerDependencies`

## 公共 API

`option: EChartsOption`（必填）、`width`（默认 `100%`）、`height`（默认 `300px`）、`notMerge`（默认 `true`）。`defineExpose().getChart()` 返回底层实例；卸载时自动销毁。

## 生命周期与错误处理

`onMounted` 初始化并 `setOption`；`option` 深度监听触发重绘；优先用 `ResizeObserver` 跟随容器尺寸，无该 API 时降级到 `window.resize`。`option` 的合法性由 ECharts 自身判定，组件不吞异常、不伪造兜底图。

## 验证

在 studio 根运行 `node scripts/naming-check/cli.mjs ..` 与 `node scripts/component-docs/index.mjs`；在仓库根运行 `bun run typecheck:frontend`。本包尚未被组件文档门禁的目录表收录，README/截图按同口径自查。
