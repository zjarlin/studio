# Table

声明式表格 + 分页。列由 `columns` 描述，单元格默认取 `row[field]`，需要自定义时用同名字段插槽。

```vue
<Table
  :columns="[
    { field: 'code', label: '设备编号', width: 120 },
    { field: 'name', label: '设备名称', minWidth: 140 },
    { field: 'status', label: '状态', width: 110 },
    { field: 'action', label: '操作', width: 130 }
  ]"
  :data="rows"
  selection
  :pagination="{ total: 42 }"
  :current-page="page"
  :page-size="size"
  @selection-change="onSelect"
>
  <template #status="{ row }">
    <DictTag type="common_status" :value="row.status" />
  </template>
</Table>
```

| prop                   | 类型                  | 默认     | 说明                                           |
| ---------------------- | --------------------- | -------- | ---------------------------------------------- |
| `columns`              | `TableColumn[]`       | `[]`     | 列定义                                         |
| `data`                 | `object[]`            | —        | 行数据                                         |
| `selection`            | `boolean`             | false    | 多选列（**由本 prop 渲染，不要再手写一列**）   |
| `reserveSelection`     | `boolean`             | false    | 数据刷新后保留选中（需 `row-key`）             |
| `expand`               | `boolean`             | false    | 展开行                                         |
| `pagination`           | `{ total: number }`   | —        | 传了才显示分页条                               |
| `currentPage`          | `number`              | `1`      | 当前页                                         |
| `pageSize`             | `number`              | `10`     | 每页条数                                       |
| `loading`              | `boolean`             | false    | 加载遮罩                                       |
| `showOverflowTooltip`  | `boolean`             | true     | 单元格超长显示 tooltip                         |
| `align` / `headerAlign`| `'left'\|'center'\|'right'` | —  | 对齐方式                                       |

| 事件               | 参数            |
| ------------------ | --------------- |
| `update:currentPage` | `page`        |
| `update:pageSize`    | `size`        |
| `selectionChange`    | 选中行数组    |
| `register`           | 表格方法句柄  |

多选列是 `selection` 这个 prop 自己加的（`width=50`）。`columns` 里再写一列
`type: 'selection'` 会出现两列复选框 —— 这是实际踩过的坑，已从本仓用例里修掉。

## 形态

![Table](./docs/table.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-table` 生成（多选 + 自定义状态列 + 分页）。
