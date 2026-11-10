/**
 * 页面到低代码模型的归属解析。
 *
 * 菜单由 Studio 元数据生成，两者是可推导的，因此不需要额外注册表：
 * 菜单 `component` 为 `<类名>/index`、`componentName` 为 `<类名>Generated`（页面源码在
 * `studio/packages/biz/iot/src/views/<类名>`，类名以 `componentName` 后缀为准），
 * 生成页签的 `route.name` / `route.path` 与模型 `routeConfig` 同源。
 *
 * 纯函数，不含 Vue 与请求代码，供宿主页签入口与 node --test 共用。
 */

/** 历史生成页的组件路径（带 generated/ 前缀）；当前菜单已改用 <类名>/index，运行时按 componentName 解析。 */
const GENERATED_COMPONENT = /^generated\/([A-Za-z0-9_$]+)\/index$/

/** 生成菜单的 componentName 后缀。 */
const GENERATED_SUFFIX = 'Generated'

/** 页面路径比较：忽略查询串、hash 与首尾斜杠，兼容菜单 path 与 routeConfig.path 两种写法。 */
export function normalizeRoutePath(value) {
  if (typeof value !== 'string') {
    return ''
  }
  return value.split('?')[0].split('#')[0].replace(/\/+$/, '').replace(/^\/+/, '')
}

/** 从生成的菜单组件路径解析类名，例如 generated/IotProduct/index -> IotProduct。 */
export function classNameFromComponent(component) {
  if (typeof component !== 'string') {
    return ''
  }
  const matched = GENERATED_COMPONENT.exec(component.trim())
  return matched ? matched[1] : ''
}

/** 兜底线索：生成的菜单 componentName 形如 IotProductGenerated。 */
export function classNameFromRouteName(name) {
  if (typeof name !== 'string') {
    return ''
  }
  const trimmed = name.trim()
  return trimmed.endsWith(GENERATED_SUFFIX) ? trimmed.slice(0, -GENERATED_SUFFIX.length) : ''
}

/**
 * 在模型清单里定位当前页面对应的低代码模型。
 * 先按页面路径精确匹配（菜单 path 由 routeConfig.path 生成），再按类名兜底。
 */
export function resolvePageModel(models, routePath, className) {
  if (!Array.isArray(models)) {
    return undefined
  }
  const target = normalizeRoutePath(routePath)
  if (target) {
    const byPath = models.find((model) => normalizeRoutePath(model?.routeConfig?.path) === target)
    if (byPath) {
      return byPath
    }
  }
  const expectedClass = typeof className === 'string' ? className.trim() : ''
  if (expectedClass) {
    return models.find((model) => model?.className === expectedClass)
  }
  return undefined
}
