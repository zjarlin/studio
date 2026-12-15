# CardMatrix

自适应集合矩阵，供画面、图元、接口和插件等集合共用。组件只负责循环 `T` 集合并通过作用域插槽渲染，不处理筛选或业务操作。列宽最小 260px，窄容器自动收敛为单列。

布局由 UnoCSS 原子类实现（`presetWind3`）；`minColumnWidth` / `gap` 仍通过两个 `--card-matrix-*` 自定义属性传入。宿主构建必须安装 `unocss` 并启用该预设，否则阵列会退化成默认块布局；本仓 `ui/vite.config.ts` 已接线。

```vue
<CardMatrix :items="items" :key-of="(item) => item.id" v-slot="{ item }">
  <ItemCard :item="item" />
</CardMatrix>
```

| prop     | 类型                       | 默认  | 说明                             |
| -------- | -------------------------- | ----- | -------------------------------- |
| `items`  | `T[]`                      | `[]`  | 集合                             |
| `keyOf`  | `(item: T) => string`      | —     | 行标识，缺省用下标               |

| 插槽      | 作用域   |
| --------- | -------- |
| `default` | `{ item }` |

## 形态

![CardMatrix](./docs/card-matrix.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-card-matrix` 生成（4 项，列宽自适应最小 260px）。
