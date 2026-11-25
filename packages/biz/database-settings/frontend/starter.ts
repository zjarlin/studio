import { defineAsyncComponent, defineComponent, h } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { Coin } from '@element-plus/icons-vue'
import { ElIcon } from 'element-plus'
import {
    LayoutHeaderContribution,
    OPEN_SETTINGS,
    SettingsTabContribution,
} from '@zjarlin/layout'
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
        const open = useService(OPEN_SETTINGS, { optional: true })
        return () => visible() && open ? h('button', {
            type: 'button', class: 'icon-button', title: labels.title, 'aria-label': labels.title,
            onClick: () => open(tab),
        }, [h(ElIcon, () => h(Coin))]) : null
    },
})

/** 顶栏按钮：把「打开设置抽屉的数据库页签」做成一个入口。 */
class DatabaseHeaderContribution extends LayoutHeaderContribution {
    readonly id = tab
    readonly component = HeaderButton
    override readonly order = 110
}

/** 设置页签：管理后端主库的启动连接。 */
class DatabaseSettingsTabContribution extends SettingsTabContribution {
    readonly id = tab
    readonly title = labels.title
    readonly visible = visible
    readonly managesOwnSave = true
    readonly component = defineAsyncComponent(() => import('./ConnectionSettings.vue'))
}

@Single(MarketPluginStarter)
export class DatabaseSettingsStarter extends MarketPluginStarter {
    override readonly manifest = {
        id: 'database-settings/connection', name: labels.title, category: 'layout', builtIn: true,
        description: '管理后端主库的启动连接。',
    } as const
    override readonly inject = ['di']

    override apply(ctx: PluginContext): void {
        // 两条贡献写进同一个容器、随本插件 Fiber 卸载；不存在第二个注册表。
        ctx.di.contribute(LayoutHeaderContribution, new DatabaseHeaderContribution())
        ctx.di.contribute(SettingsTabContribution, new DatabaseSettingsTabContribution())
    }
}
