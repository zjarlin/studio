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
export function deviceQuery({ productId, categoryId, keyword, deviceStatus, pageNo = 1, pageSize = 10 } = {}) {
  if (productId === undefined || productId === null || productId === '') return null
  const query = { pageNo, pageSize, productId: String(productId) }
  const text = String(keyword ?? '').trim()
  if (text) query.deviceName = text
  if (categoryId !== undefined && categoryId !== null && categoryId !== '') {
    query.categoryId = String(categoryId)
  }
  // 连接状态筛选，不是启用状态 `status`：两者在业务上回答不同问题。
  if (deviceStatus !== undefined && deviceStatus !== null && deviceStatus !== '') {
    query.deviceStatus = String(deviceStatus)
  }
  return query
}

/**
 * 切换产品时的选择状态：产品变了才清空右栏关键词与筛选，
 * 重复点同一个产品不应该把用户已经设好的筛选重置掉。
 *
 * 连接状态也属于右栏筛选：换产品时一起清空，否则上一个产品的「在线」筛选
 * 会悄悄带到新产品的设备列表里，看起来像新产品的设备缺失。
 */
export function nextProductSelection(state, productId) {
  if (state.productId === productId) return state
  return {
    productId,
    deviceKeyword: '',
    deviceCategoryId: '',
    deviceConnectionStatus: ''
  }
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
 *
 * ## 关键词搜索为什么不能沿用「不在列表里就丢弃」
 *
 * 关键词改由服务端按 `name` 过滤后，返回的 `products` 只是命中行。当前选中的产品
 * 名称不含关键词时不会出现在这一页里，但它仍然存在，右侧设备列表也没有理由清空。
 * 所以关键词非空时保留选中，由调用方按编号单独补名称；清空关键词后回到正常列表，
 * 再按「是否命中」判断。分类筛选不经过这里（`productRows` 只是前端投影），不受影响。
 */
export function selectionWhenFiltered(products, productId, { keyword } = {}) {
  if (productId === undefined || productId === null || productId === '') return ''
  if (String(keyword ?? '').trim()) return String(productId)
  const exists = toRows(products).some((row) => row.id === String(productId))
  return exists ? String(productId) : ''
}

/**
 * 产品栏标题右侧的数量。
 *
 * 两个数字不能互相顶替：
 * - `visible`：当前树里真正渲染出来的行数（服务端关键词 + 前端分类子树筛选后）；
 * - `matched`：后端按关键词命中的总数（`page.total`）。
 *
 * 以前这里把「返回数组的长度」当总数，列表被 `pageSize` 截断时会把 200 说成
 * 「你有 200 个产品」，用户既看不到第 201 个，也没有任何提示。现在命中数大于
 * 实际行数时明写「已截断」，让用户知道还有没显示出来的行。
 */
export function productCountLabel(visible, matched) {
  const shown = Number(visible) || 0
  const hits = Number(matched) || 0
  if (!hits) return ''
  return shown === hits ? `${hits} 个产品` : `${shown} / ${hits}（已截断）`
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

/**
 * 设备行的启用状态：`common_status` 字典是 0 关闭 / 1 开启。
 *
 * 这个字段回答「这台设备在系统里有没有被启用」，不回答「现场连没连上」。
 * 连接状态在 `deviceStatus`，见 {@link deviceConnectionStatusTag}。
 */
export function deviceStatusTag(status) {
  if (status === 1 || status === '1') return { text: '启用', type: 'success' }
  if (status === 0 || status === '0') return { text: '停用', type: 'info' }
  return { text: '', type: 'info' }
}

/** 只有这四个值是运行时写入的枚举名，大小写不同就是别的值（真库里有 `on` / `online`）。 */
const CONNECTION_STATUS = {
  ONLINE: { text: '在线', type: 'success' },
  OFFLINE: { text: '离线', type: 'info' },
  HEARTBEAT_LOST: { text: '心跳丢失', type: 'warning' },
  DATA_ABNORMAL: { text: '数据异常', type: 'danger' }
}

/**
 * 连接状态筛选项：只列运行时真正写入的四个枚举值，顺序按「正常 → 掉线」。
 *
 * 不把真库里的 `online` / `on` 历史值列进来：它们在前端显示成「未知」，
 * 给他一个可选的「未知」会让人以为后端能稳定筛出同一批行，而实际筛的是
 * 精确字符串。未知行的数量看首页统计，不在这个下拉里制造第二套口径。
 */
export const DEVICE_CONNECTION_OPTIONS = Object.entries(CONNECTION_STATUS).map(([value, meta]) => ({
  value,
  label: meta.text,
}))

/**
 * 设备行的连接状态，精确大小写匹配四个枚举名。
 *
 * 不 `toUpperCase()`：真库里 `on` / `online` 与 `ONLINE` 并存，
 * `iot-overview` 的计数把它们算进「未知」也是这个判据。前端顺手归一，
 * 会让列表的「在线」数量与首页统计对不上。缺失或未知值回退为「未知」，
 * 空串不渲染标签，避免每一行都挂一个没有信息量的灰块。
 */
export function deviceConnectionStatusTag(status) {
  if (status === undefined || status === null || status === '') {
    return { text: '', type: 'info' }
  }
  return CONNECTION_STATUS[String(status)] ?? { text: '未知', type: 'info' }
}

/**
 * 「最后上线」列的展示值。
 *
 * 来源只能是设备的 `onlineTime`（库注释：最后上线时间）。`activeTime` 是设备激活
 * 时间，`offlineTime` 是最后离线时间，两者都不回答「最后一次连上是什么时候」，
 * 拿来顶替会把一个从没上线的设备显示成「刚上报过」。
 *
 * 它表达的是「系统最后一次确认这台设备连上」，不是当前连接状态：
 * 离线设备的最后上线时间仍然有意义，正是判断掉了多久的依据。
 *
 * 用仓库统一的 `formatPast` 手感：10 秒内「刚刚」、1 分钟内「N 秒前」、
 * 1 小时内「N 分钟前」、24 小时内「N 小时前」、3 天内「N 天前」，再久直接给日期。
 * 这里不 import `@zjarlin/ui-foundation`，因为 `.mjs` 规则文件会被 node --test
 * 直接加载，而那个包是前端运行时依赖；纯函数留在本地，边界由测试钉住。
 */
export function lastOnlineText(value, now = Date.now()) {
  if (value === undefined || value === null || value === '') return ''
  const parsed = value instanceof Date ? value.getTime() : new Date(String(value)).getTime()
  if (Number.isNaN(parsed)) return ''
  const diff = now - parsed
  if (diff < 0) {
    // 设备时钟比服务端快时会出现未来时间：照日期显示，不编「0 秒前」。
    return shortDate(parsed)
  }
  if (diff < 10_000) return '刚刚'
  if (diff < 60_000) return `${Math.floor(diff / 1000)} 秒前`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 259_200_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return shortDate(parsed)
}

/** 超过三天的日期只给到分钟，表格列宽有限，秒没有信息量。 */
function shortDate(time) {
  const date = new Date(time)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 产品行副行的文案：型号与默认协议。
 *
 * 两者都取自产品行的既有投影（`model` / `protocol.name`），不需要新的后端字段。
 * 只缺一项时只显示那一项，都缺时返回空串，调用方据此不渲染副行，
 * 避免每行挂一条「— · —」占高度又没有信息量。
 */
export function productSubtitle(row) {
  const parts = []
  const model = String(row?.model ?? '').trim()
  const protocol = String(row?.protocol?.name ?? '').trim()
  if (model) parts.push(model)
  if (protocol) parts.push(protocol)
  return parts.join(' · ')
}

/**
 * 产品行的设备与在线数。
 *
 * 返回 `undefined` 表示这一行**没有设备计数可读**（独立形态以外、后端没给
 * `devices` 数组）。有数组时按元素的 `deviceStatus` 精确统计 `ONLINE`，
 * 与设备表的连接状态列同一判据：`on` / `online` 等历史值不算在线。
 *
 * 0 台是真实数据，必须显示成「0 / 0」，不能和「没有数据」长得一样 ——
 * 评审里的判据就是「0 台与无数据不可区分」。
 */
export function productDeviceStats(row) {
  const devices = row?.devices
  if (!Array.isArray(devices)) return undefined
  const total = devices.length
  const online = devices.filter((device) => device?.deviceStatus === 'ONLINE').length
  return `${online} / ${total} 在线`
}
