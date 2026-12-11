import { defineAsyncComponent } from 'vue'
import type { Component } from 'vue'
import { getSessionState, getTenantId, getVisitTenantId } from '@zjarlin/system-auth/session'
import { SettingsTabContribution } from './extensions.ts'

/**
 * 设置中心的两个实例级配置页签：环境键值（配置中心）与数据库连接。
 *
 * ## 为什么注册在这里，而不是各自的能力包
 *
 * 「页签相不相信自己该出现」的判据是会话（登录、`super_admin`、宿主租户），
 * 会话在 `@zjarlin/system-auth`；页签的 token 与消费方在本包。两个能力包
 * （`@zjarlin/config-center`）都在本包**下游** —— 由它们注册就成包级环，
 * 于是「壳认识配置中心」这一条边只能在壳里说。
 *
 * ## 为什么两个页签绑在一起注册
 *
 * 它们写的是两件事，但**可见性判据完全相同**（同一份会话条件），而且历史上
 * 真实发生过「只留一个页签，另一个页面从此没有入口」。放在一个插件里注册，
 * 缺一个就是编译期错误；拆成两个插件只会让「漏注册一个」重新变成静默状态。
 *
 * ## 为什么是 `managesOwnSave`
 *
 * 两个页面的保存动作都直达自己的端点（`/infra/config`、`/system/database-connection`），
 * 不走设置抽屉底部的「恢复默认 / 已保存」。抽屉只负责把它们当普通页签渲染。
 */
const visible = (): boolean => {
  const session = getSessionState()
  return (
    !!session.accessToken &&
    !session.signedOut &&
    session.roles?.includes('super_admin') === true &&
    getTenantId() === getVisitTenantId()
  )
}

/**
 * 正文归各自的包：`config-center` 是配置能力的本体，壳只借出页签槽位。
 *
 * 用 `defineAsyncComponent` 而不是顶层 import：页签在抽屉打开时才需要正文，
 * 而配置中心本身在 `before-app` 就要初始化（那时不需要这两个 Vue 组件）。
 */
const configCenterPage: Component = defineAsyncComponent(
  () => import('@zjarlin/config-center/ConfigCenterManagement.vue'),
)
const databaseConnectionPage: Component = defineAsyncComponent(
  () => import('@zjarlin/config-center/ConnectionSettings.vue'),
)

class ConfigCenterTabContribution extends SettingsTabContribution {
  readonly id = 'configuration-center'
  readonly title = '配置中心'
  readonly visible = visible
  readonly managesOwnSave = true
  readonly component = configCenterPage
}

/**
 * 与配置中心分两个页签而不是合一个：这条路径会先做连通性自检、再原子替换覆盖文件，
 * 写的是「下次启动连哪个库」的部署事实；配置中心那张表是 `infra_config` 的键值，
 * 两者的写入面、失败模式与生效时机都不同，混在一页里只能靠表格再分一次类。
 *
 * `order = 10`：先看「能改什么」，再看「连的是哪个库」。
 */
class DatabaseConnectionTabContribution extends SettingsTabContribution {
  readonly id = 'database-connection'
  readonly title = '数据库连接'
  readonly visible = visible
  readonly managesOwnSave = true
  override readonly order = 10
  readonly component = databaseConnectionPage
}

export const SETTINGS_TAB_CONTRIBUTIONS: readonly SettingsTabContribution[] = [
  new ConfigCenterTabContribution(),
  new DatabaseConnectionTabContribution(),
]
