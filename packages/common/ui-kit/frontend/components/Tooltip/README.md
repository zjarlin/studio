# Tooltip

标签后跟一个问号图标，悬停显示说明。用于表单 label、配置项旁边那种「需要一句解释，
但不值得占一行」的场景。

```vue
<Tooltip title="采集周期" message="设备上报数据到平台的时间间隔，单位秒。" />
```

| prop      | 类型     | 默认                | 说明                     |
| --------- | -------- | ------------------- | ------------------------ |
| `title`   | `string` | `''`                | 显示的文字               |
| `message` | `string` | `''`                | 悬停气泡内容             |
| `icon`    | `string` | `ep:question-filled` | 图标名，走 `Icon` 组件   |

## 形态

![Tooltip 悬停](./docs/tooltip.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-tooltip` 生成；气泡是真发 `mouseenter` 触发的，不是把内容画上去的。
