/**
 * 「左产品树 / 右设备列表」的纯数据规则。
 *
 * 产品分类只是产品树的筛选字段，设备分类只是设备列表的筛选字段：两者都不是树结构，
 * 也不承载层级语义。组件只渲染与请求，哪些产品可见、右键菜单能否用、请求参数怎么拼
 * 都在这里决定，因此可以脱离浏览器用 node --test 验证。
 */

/** 后端分页行规整为 { id, name, ... }，缺失名称退回 id，避免空条目。 */
export function toRows(list) {
  if (!Array.isArray(list)) return []
  return list.map((item) => {
    const row = item && typeof item === 'object' ? item : {}
    const id = row.id === undefined || row.id === null ? '' : String(row.id)
    const name = row.name === undefined || row.name === null || row.name === '' ? id : String(row.name)
    return { ...row, id, name }
  })
}

/** 产品行上出现的分类编号；后端既可能给 categoryId 也可能给 categoryIds。 */
export function categoryIdsOf(product) {
  const values = []
  const single = product?.categoryId
  if (single !== undefined && single !== null && single !== '') values.push(String(single))
  if (Array.isArray(product?.categoryIds)) {
    for (const value of product.categoryIds) {
      if (value !== undefined && value !== null && value !== '') values.push(String(value))
    }
  }
  return [...new Set(values)]
}

/**
 * 展开选中分类及其所有子分类的编号。
 *
 * 分类树只用来算这个集合：选中上级分类时，下级分类的产品也要出现。
 * 返回值是字符串集合，避免 bigint 编号在 JS 里丢精度。
 */
export function categoryScope(categories, categoryId) {
  if (categoryId === undefined || categoryId === null || categoryId === '') return null
  const target = String(categoryId)
  const scope = new Set()
  const collect = (node) => {
    scope.add(String(node.id))
    for (const child of Array.isArray(node.children) ? node.children : []) collect(child)
  }
  const walk = (nodes) => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (String(node.id) === target) {
        collect(node)
        return true
      }
      if (walk(node.children)) return true
    }
    return false
  }
  walk(categories)
  // 分类树里找不到该编号时仍按该编号过滤，避免筛选静默失效。
  if (!scope.size) scope.add(target)
  return scope
}

/**
 * 产品节点：产品是树里的实体，没有子节点。
 *
 * `categoryIds` 与 `keyword` 都是筛选条件：不选分类表示全部，关键词匹配产品名称。
 */
export function productNodes(products, { categoryIds, keyword } = {}) {
  const text = String(keyword ?? '').trim().toLowerCase()
  const scope = categoryIds instanceof Set ? categoryIds : null
  return toRows(products)
    .filter((row) => !scope || categoryIdsOf(row).some((id) => scope.has(id)))
    .filter((row) => !text || row.name.toLowerCase().includes(text))
}

/**
 * 设备列表请求参数。
 *
 * 产品是右栏的唯一上下文：没选产品时不应发请求。设备分类与关键词只作为筛选条件，
 * 空值必须省略，避免后端把它当成 `= ''` 匹配。
 */
export function deviceQuery({ productId, categoryId, keyword, status, pageNo = 1, pageSize = 10 } = {}) {
  if (productId === undefined || productId === null || productId === '') return null
  const query = { pageNo, pageSize, productId: String(productId) }
  const text = String(keyword ?? '').trim()
  if (text) query.deviceName = text
  if (categoryId !== undefined && categoryId !== null && categoryId !== '') {
    query.categoryId = String(categoryId)
  }
  if (status !== undefined && status !== null && status !== '') query.status = status
  return query
}

/**
 * 切换产品时的选择状态：产品变了才清空右栏关键词与筛选，
 * 重复点同一个产品不应该把用户已经设好的筛选重置掉。
 */
export function nextProductSelection(state, productId) {
  if (state.productId === productId) return state
  return { productId, deviceKeyword: '', deviceCategoryId: '' }
}

/**
 * 「新增设备」落到哪个产品。
 *
 * 显式传入的编号只在它是字符串/数字时才采纳；模板写法漏掉括号时 Vue 会把
 * MouseEvent 当参数传进来，若不校验就会拿一个事件对象去当产品编号，
 * 结果设备建好了却归不到产品、右栏也看不到。取不到有效编号就退回当前选中的产品。
 */
export function resolveTargetProduct(explicit, currentProductId) {
  const isId = (value) => typeof value === 'string' || typeof value === 'number'
  const explicitId = isId(explicit) && String(explicit) !== '' ? String(explicit) : ''
  if (explicitId) return explicitId
  return isId(currentProductId) ? String(currentProductId) : ''
}

/**
 * 产品树被筛选时如何处置当前选中。
 *
 * 关键词/分类只是「哪些产品显示在树里」的筛选条件，不该顺手把右侧设备列表清空；
 * 只有该产品真的不存在了（被删除），才丢弃选中。
 */
export function selectionWhenFiltered(products, productId) {
  if (productId === undefined || productId === null || productId === '') return ''
  const exists = toRows(products).some((row) => row.id === String(productId))
  return exists ? String(productId) : ''
}

/** 产品栏标题右侧的数量：筛选时显示「命中 / 全部」，否则只显示总数。 */
export function productCountLabel(visible, total) {
  const shown = Number(visible) || 0
  const all = Number(total) || 0
  if (!all) return ''
  return shown === all ? `${all} 个产品` : `${shown} / ${all}`
}

/** 设备栏标题右侧的数量。 */
export function deviceCountLabel(total) {
  const all = Number(total) || 0
  return all > 0 ? `共 ${all} 台` : ''
}

/**
 * 分类级联选项：保留层级，交给级联选择器逐级展开。
 *
 * 分类本身有父子关系，摊平成「缩进标签」后「远程IO / DI」和「DI」看起来一样，
 * 选完也只回显一个末级名字。这里保留嵌套结构，选中后由级联器回显完整路径（面包屑），
 * 用户一眼能看出筛的是哪一支。
 *
 * 编号统一转成字符串，避免 bigint 在 JS 里丢精度；没有子节点时不带 children，
 * 级联器据此把该节点判为末级。
 */
export function categoryTreeOptions(categories) {
  return (Array.isArray(categories) ? categories : [])
    .filter((node) => node && node.id !== undefined && node.id !== null)
    .map((node) => {
      const option = { value: String(node.id), label: String(node.name ?? node.id) }
      const children = categoryTreeOptions(node.children)
      return children.length ? { ...option, children } : option
    })
}

/**
 * 产品树节点。产品是唯一实体，分类只决定哪些产品出现在树里；
 * 因此节点不带分类前缀、不出现 PROJECT 之类别的层级。
 */
export function productTree(products, { categoryIds, keyword } = {}) {
  return productNodes(products, { categoryIds, keyword })
}

/** 设备行的状态展示：只区分启用/停用，界面不暴露内部isy状态码。 */
export function deviceStatusTag(status) {
  if (status === 1 || status === '1') return { text: '启用', type: 'success' }
  if (status === 0 || status === '0') return { text: '停用', type: 'info' }
  return { text: '', type: 'info' }
}
