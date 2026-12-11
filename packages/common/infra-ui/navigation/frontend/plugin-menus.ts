import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_PLUGIN_MENUS, type HostPluginMenusPort } from '../shared/plugin-menus.ts'

/**
 * 宿主插件菜单端口。
 *
 * 这里是**函数**而不是 live-binding 快照（对比同目录 `router.ts` 的 `export let`）：
 * 市场卸载一个条目时不会重新绑定 token，只是它内部的「已装集合」变了。快照会在
 * 那一刻停在上一代，症状是「卸载了，侧栏还在」—— 正是这条端口要消灭的症状。
 * 因此每次装配菜单都重新问一次端口，代价是一次 Map/Socket 查询。
 *
 * 没有宿主（单测、独立预览）时返回空集合：**没有市场**不等于**所有页面都被卸掉**。
 */
const empty: ReadonlySet<string> = new Set<string>()

export function hiddenPluginPageComponents(): ReadonlySet<string> {
  return (
    getServiceOptional<HostPluginMenusPort>(HOST_PLUGIN_MENUS)?.hiddenPageComponents() ??
    empty
  )
}

export { HOST_PLUGIN_MENUS, type HostPluginMenusPort } from '../shared/plugin-menus.ts'
