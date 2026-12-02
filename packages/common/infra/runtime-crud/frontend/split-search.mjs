/**
 * 左树搜索：`option.split.search` 的解析，以及「一个关键词 → 两棵树」的取数。
 *
 * ## 为什么搜索也是元数据
 *
 * 左树（`option.split`）描述的是「这张子表按哪个字段归属到哪张父表」。既然归属是
 * 数据，那么「搜哪些字段」也必须是数据 —— 否则下一对表（产品/设备、目录/文件）
 * 又要在页面里写一遍「搜索框该发哪些请求」。
 *
 * ```json
 * { "resource": "dict_type", "filterProp": "dictType", "valueProp": "type",
 *   "labelProp": "name",
 *   "search": { "parent": ["name"], "child": ["label"], "minLength": 1, "limit": 50 } }
 * ```
 *
 * ## 两个 `like` 而不是一次 `OR`
 *
 * 后端 `page()` 的 `prop__like` 之间是 **AND**（每个参数一条判据）。要做到「类型名
 * 或字典项 label 命中都算」，只能**按字段各发一次请求再合并** —— 父表 N 个字段、
 * 子表 M 个字段就是 N+M 个请求，每侧最多 `limit` 行。字段数是个位数，请求量可控；
 * 换成拼一个大 `OR` 就要动后端查询语言，那是另一个量级的改动。
 *
 * ## 子表命中要挂到它所属的父节点下
 *
 * 搜 `label` 命中一行字典项时，命中的不是「类型」，用户要看到的是
 * 「IoT 物模型单位 › 未处理」。所以子表命中的行要按 `filterProp` 归到父节点上；
 * 父表那一次 `like` 没命中的父节点（常见：类型名不含关键词）要**补拉一次**
 * `valueProp__in`，否则这些子项会挂到一个只剩编码当名字的空壳节点上。
 */

/**
 * 字段名只接受裸标识符，且必须以字母开头：它们会拼成 `name__like` 这样的查询键，
 * 而 `__like` 这种「自己就是后缀」的名字拼出来是 `__like__like`（后端按最后一个
 * `__` 切成字段 `__like` + 操作符 `like`，谁也不想要这种谜题）。
 */
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/

const fields = (input) => (Array.isArray(input)
  ? input.filter((field) => typeof field === 'string' && IDENTIFIER.test(field))
  : [])

const positive = (value, fallback) => (Number.isInteger(value) && value > 0 ? value : fallback)

/**
 * 解析 `option.split.search`；没声明（或两个字段清单都为空）= 这张表没有左树搜索。
 *
 * 默认 `minLength: 1` / `limit: 50`：左树的父表本来就按「一页 200 条」取，搜索是
 * 为了从上百个类型里捞出几个，不是为了分页。
 */
export function splitSearchOf(split) {
  const value = split?.search
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const parent = fields(value.parent)
  const child = fields(value.child)
  if (parent.length === 0 && child.length === 0) return null
  return {
    parent,
    child,
    minLength: positive(value.minLength, 1),
    limit: positive(value.limit, 50),
    placeholder: typeof value.placeholder === 'string' ? value.placeholder : ''
  }
}

/** 关键词够不够长（不够 = 回到整表，不发请求）。 */
export function isSearchKeyword(search, keyword) {
  return typeof keyword === 'string' && keyword.trim().length >= (search?.minLength ?? 1)
}

const keyOf = (value) => (value === undefined || value === null ? '' : String(value))

/**
 * 关键词 → 左树节点。
 *
 * 节点形状（比父表那一行多三个键，都只为渲染与点击服务）：
 *
 * | 键 | 含义 |
 * | --- | --- |
 * | `value` | `node-key`：父节点 `p:<父值>`，子节点 `c:<父值>:<子主键>`（两侧主键可能撞车） |
 * | `item` | `true` = 这一行是子表命中，点它是「选父 + 收窄右表」 |
 * | `matchedProp` | 子节点是被哪个字段搜出来的（显示的就是那个字段的值） |
 * | `parentValue` | 子节点所属父值（点它时用来 `setBase`） |
 *
 * 父节点即使自己没有命中子项也照样出现（用户搜的就是类型名）；父节点命中但
 * 子项命中的那些也要合并进来 —— 两侧结果取并集，不是二选一。
 */
export async function searchTree(service, options) {
  const { resource, split, base = {}, keyword, rowKey = 'id' } = options
  const search = splitSearchOf(split)
  if (!search) return []
  const text = typeof keyword === 'string' ? keyword.trim() : ''
  if (!isSearchKeyword(search, text)) return []

  const limit = search.limit
  // 父表按 `labelProp` 升序（与整树视图一致）；子表按后端默认排序，点击时才收窄。
  const [parentLists, childLists] = await Promise.all([
    Promise.all(search.parent.map((field) => service.page(split.resource, {
      ...(split.query ?? {}), [`${field}__like`]: text, pageNo: 1, pageSize: limit, orderBy: split.labelProp
    }))),
    Promise.all(search.child.map((field) => service.page(resource, {
      ...base, [`${field}__like`]: text, pageNo: 1, pageSize: limit
    })))
  ])

  const parents = new Map()
  for (const row of parentLists.flatMap((page) => page?.list ?? [])) {
    const key = keyOf(row?.[split.valueProp])
    if (key !== '' && !parents.has(key)) parents.set(key, row)
  }

  // 子表命中按「归属」分组；同一个子项被多个字段命中只留第一条（连同它的匹配字段）。
  const hits = new Map()
  const childRows = childLists.flatMap((page) => page?.list ?? [])
  for (const [index, row] of childRows.entries()) {
    const parentValue = keyOf(row?.[split.filterProp])
    const id = keyOf(row?.[rowKey])
    if (parentValue === '' || id === '') continue
    const dedupe = `${parentValue}|${id}`
    if (hits.has(dedupe)) continue
    // 命中的是哪个字段：按请求顺序（search.child）逐段还原——`childLists` 与
    // `search.child` 等长且同序，`page.list` 的长度不定，所以按累计长度定位。
    hits.set(dedupe, { row, parentValue, id, matchedProp: search.child[fieldIndexAt(childLists, index)] ?? '' })
  }

  // 父表那一次 `like` 没命中的归属，补拉一次 `valueProp__in`（只补编码，不补模糊值）。
  const missing = [...new Set([...hits.values()].map((hit) => hit.parentValue))]
    .filter((key) => !parents.has(key))
  if (missing.length > 0) {
    const page = await service.page(split.resource, {
      ...(split.query ?? {}), [`${split.valueProp}__in`]: missing.join(','), pageNo: 1, pageSize: missing.length
    })
    for (const row of page?.list ?? []) {
      const key = keyOf(row?.[split.valueProp])
      if (key !== '' && !parents.has(key)) parents.set(key, row)
    }
  }

  const children = new Map()
  for (const hit of hits.values()) {
    const list = children.get(hit.parentValue) ?? []
    list.push({
      ...hit.row,
      value: `c:${hit.parentValue}:${hit.id}`,
      // 主键单独存一份：`value` 是给 el-tree 的 node-key，父值里带冒号时不能反解析。
      itemKey: hit.id,
      item: true,
      parentValue: hit.parentValue,
      matchedProp: hit.matchedProp
    })
    children.set(hit.parentValue, list)
  }

  const nodes = []
  for (const [key, row] of parents) {
    const node = { ...row, value: `p:${key}`, item: false }
    const list = children.get(key)
    if (list) node.children = list
    nodes.push(node)
  }
  // 父表被逻辑删除、`split.query` 挡掉、或别的实例刚删掉：子项仍要能看见（用编码当名字），
  // 而不是静默消失——「搜得到却点不进去」比「搜不到」更难查。
  for (const [key, list] of children) {
    if (parents.has(key)) continue
    nodes.push({ [split.labelProp]: key, [split.valueProp]: key, value: `p:${key}`, item: false, orphan: true, children: list })
  }
  return nodes
}

/** 第 `index` 条子表命中来自 `childLists` 的哪一段（请求顺序 = `search.child` 顺序）。 */
function fieldIndexAt(lists, index) {
  let cursor = 0
  for (let i = 0; i < lists.length; i++) {
    cursor += lists[i]?.list?.length ?? 0
    if (index < cursor) return i
  }
  return lists.length - 1
}

/** 搜索命中里哪些父节点该默认展开（有子项的都展开：用户要看的就是那一行）。 */
export function expandedKeysOf(nodes) {
  return nodes.filter((node) => Array.isArray(node.children) && node.children.length > 0).map((node) => node.value)
}

/** 子节点该显示的文本：被搜中的那个字段的值。 */
export function childLabelOf(node) {
  const prop = node?.matchedProp
  if (typeof prop === 'string' && prop !== '') return keyOf(node[prop])
  return ''
}
