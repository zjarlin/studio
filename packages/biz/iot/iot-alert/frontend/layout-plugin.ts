import type { Context } from '@deepseek-ai/cordis'
import { LayoutOverlayContribution, type LayoutPlugin } from '@zjarlin/layout'
import AlarmNotificationHost from './views/iot/alert/alarm/AlarmNotificationHost.vue'

/**
 * 告警实时通知的覆盖层贡献。
 *
 * 用 `ctx.di.contribute()` 而不是 `@Single`：本插件是可装卸的市场条目，卸载后
 * Vue 组件随之销毁，`useAlarmSocket` 的定时器与 WebSocket 一起回收。
 */
class AlarmOverlayContribution extends LayoutOverlayContribution {
  readonly id = 'iot-alert/alarm-notification-host'
  readonly component = AlarmNotificationHost
  override readonly order = 200
}

const plugin: LayoutPlugin = {
  name: 'iot-alert/layout',
  inject: ['di'],
  apply(ctx: Context) {
    ctx.di.contribute(LayoutOverlayContribution, new AlarmOverlayContribution())
  },
}

export default plugin
