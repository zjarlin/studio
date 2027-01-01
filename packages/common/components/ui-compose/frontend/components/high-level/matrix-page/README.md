# MatrixPage

集合页的通用阵列：分组小节（可折叠）＋ 自适应卡片矩阵 ＋ 分页 ＋ 外部选中定位。

三个页面（图元工坊、变量 / 函数、设备）共用它，保证滚动位置、选中态与分页手感一致：
翻页回到容器顶部；外部选中（左侧 Finder 点条目）先翻到所在页，再把卡片滚进视野；
同一条目重复选中用 `revealToken` 强制重新定位。

排序 / 筛选由调用方完成（传进来的 `sections` 已按渲染顺序排好），组件不读业务字段：
只认小节结构、`itemKey` 与 `keyOf`。

```vue
<MatrixPage :sections="sections" v-model:page="page" v-model:page-size="pageSize"
  :page-sizes="MATRIX_PAGE_SIZES" :selected-key="selectedCode" :reveal-token="token"
  :item-key="(item) => item.code" :pager-label="'变量分页'">
  <template #item="{ item }"><VariableCard :item="item" /></template>
</MatrixPage>
```

| prop            | 类型                                   | 默认     | 说明                                   |
| --------------- | -------------------------------------- | -------- | -------------------------------------- |
| `sections`      | `SectionListSection<T>[]`              | `[]`     | 已分组 / 已筛选的小节                  |
| `page`          | `number`                               | `1`      | 当前页（1 起，受控 `v-model:page`）    |
| `pageSize`      | `number`                               | `24`     | 每页条数（受控 `v-model:page-size`）   |
| `pageSizes`     | `number[]`                             | —        | 每页条数下拉档位                       |
| `pagerLabel`    | `string`                               | `分页`   | 分页条 `aria-label`                    |
| `emptyText`     | `string`                               | `暂无数据` | 空态文案                             |
| `collapsible`   | `boolean`                              | `true`   | 小节头可折叠                           |
| `minColumnWidth`| `string`                               | `260px`  | 卡片列最小宽度                         |
| `gap`           | `string`                               | `16px`   | 卡片间距                               |
| `keyOf`         | `(item, index) => string \| number`    | —        | 卡片行标识                             |
| `itemKey`       | `(item) => string`                     | —        | 定位用的键（匹配 `selectedKey`）       |
| `selectedKey`   | `string`                               | `''`     | 外部选中键：变化时翻页并滚动           |
| `revealToken`   | `number`                               | `0`      | 重新定位令牌（同一键重复点选时递增）   |

| 事件              | 参数           | 说明                       |
| ----------------- | -------------- | -------------------------- |
| `update:page`     | `number`       | 页码变化（含越界收敛）     |
| `update:page-size`| `number`       | 每页条数变化               |

| 插槽   | 作用域                |
| ------ | --------------------- |
| `item` | `{ item, index }`     |

没有截图：外观由调用方的卡片决定，组件只提供分组、矩阵、分页与滚动容器；图元工坊、
变量页、设备页的用例覆盖真实观感。
