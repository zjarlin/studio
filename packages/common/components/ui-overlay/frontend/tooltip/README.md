# Tooltip

标签旁的问号按钮可悬停、聚焦或点按查看说明，按 Esc 关闭。错误和必要状态应直接显示。

```vue
<Tooltip title="采集周期" message="设备上报数据到平台的时间间隔，单位秒。" />
```

| prop      | 类型     | 默认                 | 说明             |
| --------- | -------- | -------------------- | ---------------- |
| `title`   | `string` | `''`                 | 显示的文字       |
| `message` | `string` | `''`                 | 提示内容         |
| `icon`    | `string` | `ep:question-filled` | 图标名           |

浮层行为由当前 UI 皮肤的 `Tooltip` 实现提供，业务模板不直接依赖 Element Plus。

## 形态

![Tooltip 悬停](./docs/tooltip.png)
