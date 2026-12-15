# OkmEcharts

> 依赖入口与维护约束见 [AGENTS.md](./AGENTS.md)；本文件只讲使用。

通用 ECharts 容器：宿主传入 `option`，组件只负责初始化、重绘、自适应和销毁。不读主题、不认业务数据源，也不在组件内造图表配置。

```vue
<script setup lang="ts">
import { OkmEcharts } from '@zjarlin/okm-echarts'
import type { EChartsOption } from 'echarts'

const option: EChartsOption = {
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: ['Mon', 'Tue', 'Wed'] },
  yAxis: { type: 'value' },
  series: [{ type: 'bar', data: [120, 200, 150] }]
}
</script>

<template>
  <OkmEcharts :option="option" height="320px" />
</template>
```

| prop       | 类型            | 默认     | 说明                                      |
| ---------- | --------------- | -------- | ----------------------------------------- |
| `option`   | `EChartsOption` | 必填     | ECharts 配置，深度监听变化后自动 `setOption` |
| `width`    | `string`        | `'100%'` | 容器宽度                                  |
| `height`   | `string`        | `'300px'` | 容器高度                                  |
| `notMerge` | `boolean`       | `true`   | `setOption` 是否不合并旧配置              |

`defineExpose().getChart()` 返回底层 ECharts 实例，供宿主调用 `getInstanceByDom` 之外的实例 API；组件卸载时会自动 `dispose()`。

## 截图

没有截图：图表内容完全由宿主传入的 `option` 决定，脱离宿主没有固定渲染结果；当前交付环境也不含浏览器截图环节，因此不放占位图。

验证命令见 [AGENTS.md](./AGENTS.md)。
