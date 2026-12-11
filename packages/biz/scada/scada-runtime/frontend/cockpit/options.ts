/**
 * 可当驾驶舱的组态画面：**从宿主实际挂载的路由推导**，不再请求一张列表。
 *
 * 三条理由：
 *
 *   1. 后端没有「发布页列表」端点（只有按 `code` 取、解析与历史）。要列表就得新增端点，
 *      而它描述的其实是「哪些发布页被登记成了菜单」—— 那件事前端已经知道了。
 *   2. 能打开的页面 = 已登记菜单的页面。把草稿或未登记的发布页列进下拉，
 *      选中后首屏会落到一个没有路由的画面（用户看到「页面不存在」而不是画面）。
 *   3. 菜单被管理员移动、改名、停用之后，下拉当次刷新就跟着变，不需要第二处同步。
 *
 * 首页是特例：它的菜单组件是 `home/index`（`ApplicationHome`），画面却来自
 * `home_overview` 这份发布页 —— 名字与 code 不同源，所以单独映射。
 */
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_ROUTER } from '@zjarlin/navigation/shared/router'
import type { CockpitOption } from '@zjarlin/large-screen-cockpit/shared'

/** 首页发布页的稳定标识；与种子迁移 `V20261115_030000` 的 code 一致。 */
export const HOME_OVERVIEW_CODE = 'home_overview'

/** 组态里「渲染一份发布画面」的页面组件名；与菜单行的 `component` 一致。 */
const PUBLISHED_PAGE_COMPONENT = 'scada/published/index'
/** 首页菜单的页面组件名；它的画面固定是 `home_overview`。 */
const HOME_PAGE_COMPONENT = 'home/index'

/** 路由末段是发布页 code（菜单可移动到任意目录，末段稳定）。 */
function codeOf(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? ''
}

/**
 * 读当前运行期的可选画面。
 *
 * 没有宿主路由（独立预览、`node --test`）时只回首页那一份 —— 那是最小可运行集合，
 * 不是「空列表」：空列表会让设置页显示「当前没有可选的画面」，与事实不符。
 */
export async function publishedPageOptions(): Promise<readonly CockpitOption[]> {
  // `resolveService` 的第二个参数是 resolver 而不是 options：这里要的是
  // 「未装配返回 undefined」，所以直接用默认 resolver。
  const router = getServiceOptional(HOST_ROUTER)?.router
  if (!router) return [{ code: HOME_OVERVIEW_CODE, title: '首页概览' }]

  const seen = new Set<string>()
  const options: CockpitOption[] = []
  for (const record of router.getRoutes()) {
    const component = record.meta?.pageComponent
    if (component !== PUBLISHED_PAGE_COMPONENT && component !== HOME_PAGE_COMPONENT) continue
    const code = component === HOME_PAGE_COMPONENT ? HOME_OVERVIEW_CODE : codeOf(record.path)
    if (!code || seen.has(code)) continue
    seen.add(code)
    // `titleKey` 里存的是菜单名（后端下发时就是它），不是 i18n 键 —— 见 `menu-routes.mjs`。
    const title = String(record.meta?.titleKey ?? code)
    options.push({ code, title })
  }
  // 首页排在最前：它是最常被选中的那一份。
  options.sort((left, right) => {
    if (left.code === HOME_OVERVIEW_CODE) return -1
    if (right.code === HOME_OVERVIEW_CODE) return 1
    return left.title.localeCompare(right.title, 'zh-CN')
  })
  return options
}
