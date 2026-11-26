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

| prop         | 类型               | 默认                      | 说明                     |
| ------------ | ------------------ | ------------------------- | ------------------------ |
| `total`      | `number \| string` | —                         | 总条目数；`0` 时整块隐藏 |
| `page`       | `number`           | `1`                       | 当前页                   |
| `limit`      | `number`           | `20`                      | 每页条数                 |
| `pagerCount` | `number`           | 窗口 < 992px 时 5，否则 7 | 页码按钮数               |

| 事件         | 参数                          |
| ------------ | ----------------------------- |
| `update:page`  | `page`                     |
| `update:limit` | `limit`                    |
| `pagination`   | `{ page, limit }`，两者都变时只发一次 |

改每页条数后如果当前页越界，会先把 `page` 拉回第 1 页再发 `pagination`，
宿主不用自己判空页。

### `total` 为什么也收字符串

后端 `PageResult.total` 在 Kotlin 侧是 `Long` 且序列化成**字符串**（大表计数越过
`Number.MAX_SAFE_INTEGER` 后仍要精确）。页面常把 `data.total` 直接塞进 `ref(0)`，所以这里两种形态
都收，由 `@zjarlin/ui-foundation/value/paging` 的 `pageTotal()` 收敛成 number。

不能省这一步：Element Plus 用 `typeof total !== 'number'` 判「这个 prop 没传」
（`isAbsent`），收到字符串会让 `assertValidUsage` 为假 —— 表现为一条
`[ElPagination] 你使用了一些已被废弃的用法` 警告加**整条分页栏消失**，而不是显示错误的页数。
收敛只影响「够大、能算总页数」，精确计数仍由后端持有，不要为此把后端契约改成 number。

## 形态

![Pagination](./docs/pagination.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-pagination` 生成（同一张图里放了 `total=128` 与 `total=0` 两种）。
