# TreeCascader

树形下拉（级联）：「点名字 = 选中该级，点箭头 = 展开」，选完回显完整路径。

```vue
<TreeCascader v-model="filters.area" :options="areaTree" placeholder="全部" />
```

为什么不直接摊平成普通下拉：分类本身是树，摊平后「远程 IO / DI」和「DI」看着一样，
选完也只回显末级名字，看不出筛的是哪一支。

组件只认「有 `value` / `label` / `children` 的树」，不认任何业务字段；数据源与筛选语义
都留给调用方。

| prop         | 类型                  | 默认   | 说明                                     |
| ------------ | --------------------- | ------ | ---------------------------------------- |
| `modelValue` | `string`              | `''`   | 选中的节点编号；空串表示「不限」         |
| `options`    | `TreeCascaderOption[]`| —      | 树数据                                   |
| `placeholder`| `string`              | `全部` | 占位文案                                 |
| `separator`  | `string`              | ` / `  | 路径分隔符                               |
| `disabled`   | `boolean`             | false  | 只读                                     |
| `ariaLabel`  | `string`              | `''`   | 无障碍名                                 |

外层多包了一层 `span.tree-cascader`：`ElCascader` 只透传 `class`，`data-*` 与
`aria-label` 会被丢掉。调用方的 class 与无障碍属性落在这一层，测试钩子才有稳定落点。

## 形态

![TreeCascader](./docs/tree-cascader.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-tree-cascader` 生成（未选中 / 末级 / 父级 / 禁用）。
