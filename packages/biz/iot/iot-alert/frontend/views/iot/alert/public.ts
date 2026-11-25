// 告警功能切片的公开入口（SPI）。
//
// 宿主或其他功能只从这里取告警能力：目前是实时提醒挂载点。
// 页面（config/record/recipient）由 `pages.ts` 经菜单 component 装载，不需要宿主手工 import。
export { default as AlarmNotificationHost } from './alarm/AlarmNotificationHost.vue'
export { useAlarmSocket } from './alarm/useAlarmSocket.ts'

