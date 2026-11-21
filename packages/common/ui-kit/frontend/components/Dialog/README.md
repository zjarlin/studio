# Dialog

受控弹窗：标题栏自带全屏与关闭动作，关闭时由 `update:modelValue` 交回宿主。

```vue
<Dialog v-model="visible" title="新增设备" width="520px">
  <DeviceForm />
  <template #footer>
    <el-button @click="visible = false">取消</el-button>
    <el-button type="primary" @click="save">保存</el-button>
  </template>
</Dialog>
```

| prop                | 类型               | 默认       | 说明                             |
| ------------------- | ------------------ | ---------- | -------------------------------- |
| `modelValue`        | `boolean`          | false      | 是否显示                         |
| `title`             | `string`           | `Dialog`   | 标题                             |
| `fullscreen`        | `boolean`          | true       | 是否显示全屏按钮                 |
| `width`             | `string \| number` | `40%`      | 宽度                             |
| `closeOnClickModal` | `boolean`          | false      | 点遮罩是否关闭                   |
| `scroll`            | `boolean`          | false      | 正文是否套滚动容器               |
| `maxHeight`         | `string \| number` | `400px`    | `scroll` 打开时的最大高度        |

| 插槽      | 说明     |
| --------- | -------- |
| `default` | 正文     |
| `footer`  | 底部动作 |

## 形态

![Dialog](./docs/dialog.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-dialog` 生成（弹窗是浮层，按视口截）。
