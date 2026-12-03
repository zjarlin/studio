import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { connectDesktop } from './workspace/desktop.ts'
import { messages } from './i18n/messages.ts'

export default createPluginMarketRegistration({
  id: 'scada/desktop',
  name: '桌面会话',
  description: '同步登录续期、租户切换与画面会话。',
  category: 'business',
  publisher: '组态宿主',
  builtIn: true,
  plugin: {
    name: 'scada/desktop',
    inject: ['host:i18n'],
    apply(ctx) {
      // `inject` 只保证 apply 时端口**存在**，`ctx.get()` 的返回类型仍然是
      // `undefined | …`（Cordis 的 `ReflectService.get` 按「提供者 fiber 是否 active」
      // 判定，类型上无法收窄）。这里显式收一次、取不到就抛装配错误。
      const i18n = ctx.get('host:i18n')
      if (!i18n) {
        throw new Error('scada/desktop: host:i18n 未绑定；组态宿主必须先装配 @zjarlin/i18n/di')
      }
      i18n.registerMessages(messages)
      ctx.effect(() => connectDesktop(), 'scada.desktop')
    },
  },
})
