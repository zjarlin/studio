# SectionList

分组小节容器：一级分类、可选的二级设备族，标题与计数由组件统一渲染，条目内容走
`#section` 作用域槽。默认每个小节都可折叠，展开状态走 `v-model:expanded`；不传时组件
自己维护状态并初始全部展开。

```vue
<SectionList :sections="sections" v-model:expanded="expanded">
  <template #section="{ items }">
    <CardMatrix :items="items" :key-of="(item) => item.id">
      <template #default="{ item }"><ItemCard :item="item" /></template>
    </CardMatrix>
  </template>
</SectionList>
```

| prop          | 类型                      | 默认   | 说明                                     |
| ------------- | ------------------------- | ------ | ---------------------------------------- |
| `sections`    | `SectionListSection<T>[]` | `[]`   | 一级小节；`groups` 非空时渲染第二层      |
| `expanded`    | `string[]`                | —      | 展开的小节键；省略时非受控，初始全部展开 |
| `collapsible` | `boolean`                 | `true` | 是否允许点击小节头折叠                   |

| 事件              | 参数       | 说明                                |
| ----------------- | ---------- | ----------------------------------- |
| `update:expanded` | `string[]` | 展开键变化；受控用法回写 `expanded` |

| 插槽      | 作用域                      |
| --------- | --------------------------- |
| `section` | `{ section, items, depth }` |

`section.key` 缺省时按索引生成；第二层的键是 `父键/子键`。受控用法下，分组变化时
调用方要把新键补进 `expanded`，否则新小节会以收起状态出现。

布局与皮肤全部由 UnoCSS 原子类实现（`presetWind3`）。宿主构建必须安装 `unocss` 并启用
该预设；本仓 `ui/vite.config.ts` 已接线。

没有截图：组件形态由调用方的 `#section` 槽决定，图元工坊与模型库的用例覆盖真实外观；
独立截图无法固定一种有代表性的内容。
