# SplitPane

两栏分栏容器：固定侧宽度、可拖动分隔条、窄容器改上下分栏，两侧各自滚动。它只决定
「怎么分」，**不决定这一屏有多高**；调用方给根节点确定高度（`h-full` / `flex-1` / `page-viewport`）。

```vue
<SplitPane v-model:size="size" v-model:collapsed="collapsed" class="min-h-0 flex-1" size="268px" min="200px" max="268px" :breakpoints="{ stack: 720 }">
  <template #start>
    <aside class="h-full min-h-0 overflow-y-auto">左栏内容</aside>
  </template>
  <template #end>
    <section class="flex h-full min-h-0 flex-col">右栏内容</section>
  </template>
</SplitPane>
```

| prop          | 类型                 | 默认      | 说明                                                  |
| ------------- | -------------------- | --------- | ----------------------------------------------------- |
| `size`        | `string \| number`   | `'268px'` | 固定侧宽度；`v-model:size` 随拖动回写                 |
| `min` / `max` | `string \| number`   | —         | 固定侧的最小 / 最大宽度                               |
| `side`        | `'start' \| 'end'`   | `'start'` | 哪一侧固定；内层「画布自适应 + 属性固定」用 `end`     |
| `collapsed`   | `boolean`            | `false`   | 固定侧是否收起；`v-model:collapsed`                   |
| `breakpoints` | `{ stack?: number }` | —         | 容器宽度低于 `stack` 时改为上下分栏；`0` / 省略时不换 |
| `resizable`   | `boolean`            | `true`    | 是否允许拖动分隔条                                    |
| `collapsible` | `boolean`            | `true`    | 固定侧是否显示折叠按钮                                |
| `aria-label`  | `string`             | —         | 分栏整体的可访问名称                                  |

| 事件               | 参数               | 说明               |
| ------------------ | ------------------ | ------------------ |
| `update:size`      | `string \| number` | 拖动分隔条后的宽度 |
| `update:collapsed` | `boolean`          | 收起 / 展开固定侧  |

| 插槽    | 说明                       |
| ------- | -------------------------- |
| `start` | 第一栏（上下分栏时是上栏） |
| `end`   | 第二栏（上下分栏时是下栏） |

`breakpoints` 看的是**容器**宽度（`ResizeObserver`），不是视口宽度：同一组件在整页、
抽屉和弹窗里的可用宽度不同，只看 `window.innerWidth` 会让抽屉里的分栏永远不换行。

布局与皮肤全部由 UnoCSS 原子类和 Element Plus `ElSplitter` 提供（`presetWind3`）；宿主构建
必须安装 `unocss` 并启用该预设，本仓 `ui/vite.config.ts` 已接线。

没有截图：组件外观由两侧插槽的内容决定，模型素材库的用例覆盖真实分栏；独立截图无法
固定一种有代表性的内容。
