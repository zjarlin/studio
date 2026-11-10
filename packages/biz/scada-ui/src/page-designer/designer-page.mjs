/**
 * 「这个页面是不是页面设计器设计的」判定。
 *
 * 页签栏右端的九宫格图标只对设计器产出的页面有意义：它跳到设计器继续改这张画面。
 * 传统业务页（产品与设备、告警记录等）的源码是手写的，点进去只会打开一个空白工程，
 * 因此这类页面一律不显示该图标。
 *
 * 清单按「路由名 + 路径」显式登记，不靠路径前缀或菜单名猜测：
 * 设计结果目前只落在项目画面资产上（图元设备页按设计器画面渲染），
 * 等设计结果回写生成页后，把对应路由加进这份清单即可，判定逻辑不用改。
 */

/** 由页面设计器产出内容的页面。 */
const DESIGNER_PAGES = [{ name: 'PageWidgetTestDevice', path: '/page-widget-test/device' }]

/** 路径比较口径：忽略查询串、hash 与首尾斜杠。 */
function normalizePath(value) {
  if (typeof value !== 'string') {
    return ''
  }
  return value
    .split('?')[0]
    .split('#')[0]
    .trim()
    .replace(/\/+$/, '')
    .replace(/^\/+/, '')
}

/**
 * 当前路由是不是页面设计器设计的页面。
 * 先按路径匹配、再按路由名兜底：菜单被改名但组件不变时仍能识别。
 */
export function isDesignerPage(route) {
  if (!route || typeof route !== 'object') {
    return false
  }
  const target = normalizePath(route.path)
  const name = typeof route.name === 'string' ? route.name.trim() : ''
  if (!target && !name) {
    return false
  }
  return DESIGNER_PAGES.some((page) => {
    if (target && normalizePath(page.path) === target) {
      return true
    }
    return Boolean(name) && page.name === name
  })
}
