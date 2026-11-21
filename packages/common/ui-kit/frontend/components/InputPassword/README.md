# InputPassword

密码输入框，可切换明文；`strength` 打开后用 zxcvbn 给密码打分并按分档着色。

```vue
<InputPassword v-model="form.password" />
<InputPassword v-model="form.password" strength />
```

尺寸（`size`）直接传给 `el-input`，或在 `el-form` / `el-config-provider` 下由 Element Plus 继承；
组件自身不再维护尺寸类名。未消费的 attrs 直接落到 `el-input` 上，所以 `placeholder` /
`disabled` / `show-word-limit` 等照常可用。

| prop         | 类型      | 默认  | 说明                         |
| ------------ | --------- | ----- | ---------------------------- |
| `modelValue` | `string`  | `''`  | 密码                         |
| `strength`   | `boolean` | false | 是否显示强度条并着色         |

## 形态

![InputPassword](./docs/input-password.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-input-password` 生成（同一张图里放了无强度、弱、强三种）。
