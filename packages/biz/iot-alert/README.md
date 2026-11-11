# 告警功能包（@zjarlin/iot-alert-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-alert-ui": "link:../studio/packages/biz/iot-alert"`，告警配置 / 记录 /
接收人三个页面与实时提醒通道就同时到位，不需要再引用包内任何深层文件。

```
pages.ts                              页面入口（import.meta.glob('./src/views/**')）
src/views/iot/alert/public.ts          公开入口：实时提醒挂载点
src/views/iot/alert/api/               告警配置、记录、推送人、场景规则接口
src/views/iot/alert/alarm/             实时通道（socket 纯函数 + composable + 宿主挂载点）
src/views/iot/alert/{config,record,recipient}/   三个页面
```

## 边界

- 页面由后端菜单 `component`（`iot/alert/config/index` 等）解析，宿主不写第二份路由表。
- 宿主 `Layout` 只从 `views/iot/alert/public` 取 `AlarmNotificationHost`；切片内部文件不外泄，
  门禁 `node scripts/shell-thin/reach.mjs --feature-packages` 会拦住跨切片直连。
- 接口、类型、composable 与可单测的纯函数（`alarmSocket.mjs`）都在本包内，
  `node --test src/views/iot/alert/alarm/alarmSocket.test.mjs` 可独立验证。
