# Tooltip

标签旁的问号按钮可悬停、聚焦或点按查看说明，按 Esc 关闭。错误和必要状态应直接显示。

```vue
<Tooltip title="采集周期" message="设备上报数据到平台的时间间隔，单位秒。" />
```

| prop      | 类型     | 默认                | 说明                     |
| --------- | -------- | ------------------- | ------------------------ |
| `title`   | `string` | `''`                | 显示的文字               |
| `message` | `string` | `''`                | 悬停气泡内容             |
| `icon`    | `string` | `ep:question-filled` | 默认用内置问号，其余图标走 `Icon` 组件 |

## 形态

![Tooltip 悬停](./docs/tooltip.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-tooltip` 生成；气泡是真发 `mouseenter` 触发的，不是把内容画上去的。
