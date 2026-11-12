# CardMatrix

自适应卡片矩阵，供画面、图元与接口等集合共用。默认插槽接收任意卡片；不处理数据、筛选或业务操作。列宽最小 260px，窄容器自动收敛为单列，单张卡片不会拉满整行高度。

```vue
<CardMatrix><ItemCard v-for="item in items" :key="item.id" :item="item" /></CardMatrix>
```
