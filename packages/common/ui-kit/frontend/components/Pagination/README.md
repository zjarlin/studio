# Pagination

分页条：总数、每页条数、页码、跳页。`total` 为 0 时整块不渲染 —— 空列表不该出现一条
「共 0 条」的分页栏。

```vue
<Pagination
  :total="total"
  :page="page"
  :limit="limit"
  @update:page="page = $event"
  @update:limit="limit = $event"
  @pagination="reload"
/>
```

| prop         | 类型     | 默认                              | 说明                       |
| ------------ | -------- | --------------------------------- | -------------------------- |
| `total`      | `number` | —                                 | 总条目数；`0` 时整块隐藏   |
| `page`       | `number` | `1`                               | 当前页                     |
| `limit`      | `number` | `20`                              | 每页条数                   |
| `pagerCount` | `number` | 窗口 < 992px 时 5，否则 7         | 页码按钮数                 |

| 事件         | 参数                          |
| ------------ | ----------------------------- |
| `update:page`  | `page`                     |
| `update:limit` | `limit`                    |
| `pagination`   | `{ page, limit }`，两者都变时只发一次 |

改每页条数后如果当前页越界，会先把 `page` 拉回第 1 页再发 `pagination`，
宿主不用自己判空页。

## 形态

![Pagination](./docs/pagination.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-pagination` 生成（同一张图里放了 `total=128` 与 `total=0` 两种）。
