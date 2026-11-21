# Search

基于 `Form` 的查询表单：一行铺开条件，右侧查询 / 重置，可选展开收起。

```vue
<Search :schema="schema" :model="params" @search="reload" @reset="reload">
  <template #actionMore>
    <el-button type="primary" plain>新增</el-button>
  </template>
</Search>
```

| prop             | 类型                       | 默认     | 说明                                 |
| ---------------- | -------------------------- | -------- | ------------------------------------ |
| `schema`         | `FormSchema[]`             | `[]`     | 查询条件                             |
| `model`          | `object`                   | `{}`     | 查询参数                             |
| `layout`         | `'inline' \| 'bottom'`     | `inline` | 按钮跟随条件 / 单独一行              |
| `buttomPosition` | `'left' \| 'center' \| 'right'` | `center` | `bottom` 布局时的按钮对齐        |
| `showSearch`     | `boolean`                  | true     | 是否显示查询按钮                     |
| `showReset`      | `boolean`                  | true     | 是否显示重置按钮                     |
| `expand`         | `boolean`                  | false    | 是否显示展开 / 收起                  |
| `expandField`    | `string`                   | `''`     | 折叠时保留到哪个字段为止             |
| `labelWidth`     | `string \| number`         | `auto`   | label 宽度                           |

| 事件     | 参数            |
| -------- | --------------- |
| `search` | 表单数据        |
| `reset`  | 表单数据        |

## 形态

![Search](./docs/search.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-search` 生成。
