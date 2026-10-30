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
 * 产品节点的右键菜单：只放产品自身的能力。
 *
 * 「新增设备」不在这里：它属于设备栏，常驻入口是设备栏头部的按钮。
 * 同一个动作两处可点会让人猜哪个才是正路，也容易在改文案时只改一处。
 */
export function productMenu() {
  return [
    { command: 'thing-model', label: '物模型' },
    { command: 'assembly', label: '连接与点位' },
    { command: 'read', label: '试读' },
    { command: 'edit', label: '编辑产品' },
    { command: 'delete', label: '删除产品', danger: true }
  ]
}

/**
 * 右键菜单的落点。
 *
 * 鼠标坐标是「点击位置」，不是「菜单位置」：靠近视口右下角打开时必须回收到可见范围，
 * 否则菜单会溢出屏幕外点不到最后几项（尤其「删除产品」）。margin 是离边缘的安全距离。
 */
export function clampMenuPosition({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  margin = 8
} = {}) {
  const maxLeft = Math.max(margin, Number(viewportWidth) - Number(width) - margin)
  const maxTop = Math.max(margin, Number(viewportHeight) - Number(height) - margin)
  return {
    left: Math.min(Math.max(margin, Number(x)), maxLeft),
    top: Math.min(Math.max(margin, Number(y)), maxTop)
  }
}

/**
 * 菜单跟着锚点元素走。
 *
 * 右键坐标只在「点下的那一刻」是对的：产品树滚一下，同一个坐标就指向别的产品，
 * 菜单要么浮在错误位置，要么被粗暴收起（实测点击按钮后 el-tree 会滚动一次，
 * 于是菜单刚出现就消失）。这里按「元素矩形 + 点击点相对元素左上角的偏移」重算落点，
 * 元素滚出可见区域（clip）时才返回 null 表示收起。
 */
export function anchorMenuPosition({
  rect,
  offset,
  size,
  clip,
  viewportWidth,
  viewportHeight,
  margin = 8
} = {}) {
  if (!rect || !size || !clip) return null
  const anchor = {
    x: Number(rect.left) + Number(offset?.x ?? 0),
    y: Number(rect.top) + Number(offset?.y ?? 0)
  }
  const inside =
    anchor.x >= clip.left && anchor.x <= clip.right && anchor.y >= clip.top && anchor.y <= clip.bottom
  if (!inside) return null
  // 只按可见区域判断「锚点还在」；菜单本身仍允许铺到可见区域之外，用视口边界收敛。
  return clampMenuPosition({
    x: anchor.x,
    y: anchor.y,
    width: size.width,
    height: size.height,
    viewportWidth,
    viewportHeight,
    margin
  })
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

/** 试读结果的一句话结论：全部正常时不制造噪音，异常时必须点名。 */
export function sampleSummary(rows) {
  if (!Array.isArray(rows) || !rows.length) return { type: 'info', text: '' }
  const failed = rows.filter((row) => !row || !row.ok)
  if (!failed.length) {
    return { type: 'success', text: `${rows.length} 个点位全部正常` }
  }
  const keys = failed.slice(0, 3).map((row) => row?.key || '未知点位')
  const more = failed.length > keys.length ? ` 等 ${failed.length} 个` : ''
  return { type: 'error', text: `${keys.join('、')}${more} 读数异常` }
}

/** 试读结果规整为表格行；质量不是 OK 或带错误时必须显式展示。 */
export function sampleRows(samples) {
  if (!Array.isArray(samples)) return []
  return samples.map((sample) => {
    const row = sample && typeof sample === 'object' ? sample : {}
    const quality = String(row.quality ?? '')
    return {
      key: String(row.key ?? row.propertyId ?? ''),
      value: formatSampleValue(row.value),
      raw: row.value,
      quality,
      error: row.error === undefined || row.error === null ? '' : String(row.error),
      ok: quality === 'OK' && !row.error
    }
  })
}

/** 展示用值：布尔/数字原样，对象转 JSON，空值显示为「-」。 */
export function formatSampleValue(value) {
  if (value === undefined || value === null || value === '') return '-'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * 分类下拉选项：分类本身只作为筛选字段，因此这里摊平成「缩进标签」而不是树控件。
 * 选项编号一律转成字符串，避免 bigint 在 JS 里丢精度。
 */
export function categoryOptions(categories, depth = 0, output = []) {
  for (const node of Array.isArray(categories) ? categories : []) {
    if (!node || node.id === undefined || node.id === null) continue
    const name = String(node.name ?? node.id)
    output.push({ value: String(node.id), label: `${'　'.repeat(depth)}${name}`, name })
    categoryOptions(node.children, depth + 1, output)
  }
  return output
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
