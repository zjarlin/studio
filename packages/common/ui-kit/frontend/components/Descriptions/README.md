# Descriptions

schema 驱动的描述列表，按宿主移动端状态在横向 / 纵向排版之间切换。

```vue
<Descriptions
  title="设备详情"
  :columns="3"
  :data="detail"
  :schema="[
    { field: 'code', label: '设备编号' },
    { field: 'status', label: '状态', dictType: 'common_status' },
    { field: 'installedAt', label: '投运时间', dateFormat: 'YYYY-MM-DD' }
  ]"
/>
```

| prop       | 类型                 | 默认  | 说明                                         |
| ---------- | -------------------- | ----- | -------------------------------------------- |
| `title`    | `string`             | `''`  | 标题；为空时整个头部不渲染                   |
| `message`  | `string`             | `''`  | 标题旁的说明气泡                             |
| `columns`  | `number`             | `1`   | 每行几列                                     |
| `collapse` | `boolean`            | true  | 头部可折叠（点标题收起正文）                 |
| `schema`   | `DescriptionsSchema[]` | `[]` | 字段定义                                     |
| `data`     | `object`             | `{}`  | 数据                                         |

`schema` 项除了 `field` / `label` 还支持 `dictType`（走 `DictTag`）、`dateFormat`（走 dayjs）、
`mappedField`（显示另一个字段）与 `span`。每个字段还能用同名插槽 `<template #status>` 接管。

## 形态

![Descriptions](./docs/descriptions.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-descriptions` 生成（含日期格式化与字典列）。
