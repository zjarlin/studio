# IconSelect

可搜索的图标选择器，前缀实时预览当前选中的图标。

```vue
<IconSelect v-model="form.icon" clearable />
```

选项来自 `../Icon/icons` 的 `iconOptions`（无头图标短名，如 `grid`、`arrow-down`）。
占位文案走宿主词条 `pageHost.selectIcon`。

| prop         | 类型      | 默认  | 说明                     |
| ------------ | --------- | ----- | ------------------------ |
| `modelValue` | `string`  | `''`  | 图标名                   |
| `clearable`  | `boolean` | false | 是否允许清空             |

## 形态

![IconSelect](./docs/icon-select.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-icon-select` 生成。
