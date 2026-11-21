import { defineAsyncComponent, defineComponent, h, inject } from 'vue'
import { Coin } from '@element-plus/icons-vue'
import { ElIcon } from 'element-plus'
import { LAYOUT_HEADER_SLOT, LAYOUT_SETTINGS_SLOT, OPEN_SETTINGS } from '@zjarlin/layout'
import { Single } from '@zjarlin/cordis-ext/frontend'
import { MarketPluginStarter, type PluginContext } from '@zjarlin/plugin-market/shared'
import { getSessionState, getTenantId, getVisitTenantId } from '@zjarlin/system-auth/session'
import { labels } from './messages.ts'

const tab = 'database-connection'
const visible = () => {
  const session = getSessionState()
  return !!session.accessToken && !session.signedOut && session.roles?.includes('super_admin') === true
    && getTenantId() === getVisitTenantId()
}

const HeaderButton = defineComponent({
  setup() {
    const open = inject(OPEN_SETTINGS)
    return () => visible() && open ? h('button', {
      type: 'button', class: 'icon-button', title: labels.title, 'aria-label': labels.title,
      onClick: () => open(tab),
    }, [h(ElIcon, () => h(Coin))]) : null
  },
})

@Single(MarketPluginStarter)
export class DatabaseSettingsStarter extends MarketPluginStarter {
  override readonly manifest = {
    id: 'database-settings/connection', name: labels.title, category: 'layout', builtIn: true,
    description: '管理后端主库的启动连接。',
  } as const
  override readonly inject = ['layout']

  override apply(ctx: PluginContext): void {
    ctx.layout.register(LAYOUT_HEADER_SLOT, { id: tab, component: HeaderButton, order: 110 })
    ctx.layout.register(LAYOUT_SETTINGS_SLOT, {
      id: tab, title: labels.title, visible, managesOwnSave: true,
      component: defineAsyncComponent(() => import('./ConnectionSettings.vue')),
    })
  }
}
