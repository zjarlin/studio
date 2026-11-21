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
      ctx.get('host:i18n').registerMessages(messages)
      ctx.effect(() => connectDesktop(), 'scada.desktop')
    },
  },
})
