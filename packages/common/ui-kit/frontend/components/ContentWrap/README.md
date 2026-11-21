# ContentWrap

内容卡片：标题、标题旁的说明气泡、右上角操作区，正文走默认插槽。

```vue
<ContentWrap title="设备台账" message="展示当前项目下的全部设备。">
  <template #header>
    <el-button type="primary" size="small">新增设备</el-button>
  </template>
  <DeviceTable />
</ContentWrap>
```

`title` 为空且没有 `header` 插槽时整个头部不渲染；`message` 为空时不出问号图标。

| prop        | 类型                   | 默认            | 说明             |
| ----------- | ---------------------- | --------------- | ---------------- |
| `title`     | `string`               | `''`            | 卡片标题         |
| `message`   | `string`               | `''`            | 标题旁的说明     |
| `bodyStyle` | `CSSProperties`        | `{padding:'10px'}` | 正文内联样式  |

| 插槽      | 说明                       |
| --------- | -------------------------- |
| `default` | 正文                       |
| `header`  | 标题栏右侧的操作区         |

## 形态

![ContentWrap](./docs/content-wrap.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-content-wrap` 生成。
