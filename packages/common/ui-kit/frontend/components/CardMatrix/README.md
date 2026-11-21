# CardMatrix

自适应集合矩阵，供画面、图元、接口和插件等集合共用。组件只负责循环 `T` 集合并通过作用域插槽渲染，不处理筛选或业务操作。列宽最小 260px，窄容器自动收敛为单列。

```vue
<CardMatrix :items="items" :key-of="(item) => item.id" v-slot="{ item }">
  <ItemCard :item="item" />
</CardMatrix>
```
