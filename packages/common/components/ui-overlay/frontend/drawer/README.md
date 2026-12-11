# Drawer

从一侧滑入的抽屉，头部与底部动作都可替换。

```vue
<Drawer v-model="visible" title="筛选条件" size="420px" direction="rtl">
  <FilterForm />
  <template #footer>
    <el-button @click="reset">重置</el-button>
    <el-button type="primary" @click="apply">应用</el-button>
  </template>
</Drawer>
```

| prop                | 类型                          | 默认      | 说明                     |
| ------------------- | ----------------------------- | --------- | ------------------------ |
| `modelValue`        | `boolean`                     | —         | 是否显示                 |
| `title`             | `string`                      | `默认标题` | 标题                    |
| `size`              | `string \| number`            | `25%`     | 宽（高）度               |
| `direction`         | `'rtl' \| 'ltr' \| 'ttb' \| 'btt'` | `rtl` | 滑入方向              |
| `closeOnClickModal` | `boolean`                     | true      | 点遮罩是否关闭           |
| `isHeader`          | `boolean`                     | true      | 是否显示头部             |

| 事件            | 说明           |
| --------------- | -------------- |
| `close`         | 关闭           |
| `confirm`       | 头部/底部确认  |
| `cancel`        | 取消           |

## 形态

![Drawer](./docs/drawer.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-drawer` 生成（抽屉是浮层，按视口截）。
