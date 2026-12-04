// 工作台分栏浏览的数据模型（纯函数）。
//
// 四个根（画面 / 图元 / 接口 / 模型素材）共用同一套「目录树 + 条目归属」结构：
// - 目录是用户自己建的，可以任意嵌套，跟着租户布局（layout.explorer）落库；
// - 条目本身仍以资产库为唯一事实源，目录里只存 `<code>` 引用；资产被删掉时引用自然失效；
// - 图元分类目录由资产元数据推导；用户改的显示名称单独保存在租户布局里。
//
// 这里不出现任何业务名词：根名、空目录提示、未分类名都由调用方传入。
// 模型素材按素材包分类生成只读目录，不使用租户布局中的目录与归属。
export const EXPLORER_ROOTS = ['views', 'symbols', 'apis', 'models']
const VERSION = 1
const MAX_NAME = 40

/** 创建一棵空树；`folders` 按根分组，`placement` 记录条目挂在哪个目录下。 */
export function emptyExplorerTree() {
  return {
    version: VERSION,
    folders: { views: [], symbols: [], apis: [], models: [] },
    placement: { views: {}, symbols: {}, apis: {}, models: {} },
    symbolCategoryNames: {}
  }
}

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value) => (typeof value === 'string' ? value : '')

/** 目录名只做长度与空白收敛：允许中文、空格与符号，重名由调用方拦。 */
export function normalizeFolderName(value) {
  return text(value).trim().replace(/\s+/g, ' ').slice(0, MAX_NAME)
}

/** 读取 layout.explorer 时容错：任何脏字段都退回默认值，不能让旧布局阻塞工作台打开。 */
export function normalizeExplorerTree(value) {
  const tree = emptyExplorerTree()
  if (!isPlainObject(value)) return tree
  for (const root of EXPLORER_ROOTS) {
    const folders = Array.isArray(value.folders?.[root]) ? value.folders[root] : []
    tree.folders[root] = normalizeFolders(folders)
    const placement = isPlainObject(value.placement?.[root]) ? value.placement[root] : {}
    tree.placement[root] = Object.fromEntries(
      Object.entries(placement)
        .map(([code, folderId]) => [text(code), text(folderId)])
        .filter(([code, folderId]) => code && folderId)
    )
  }
  if (isPlainObject(value.symbolCategoryNames)) {
    tree.symbolCategoryNames = Object.fromEntries(
      Object.entries(value.symbolCategoryNames)
        .map(([id, name]) => [id, normalizeFolderName(name)])
        .filter(([id, name]) => id.startsWith('category:') && name)
    )
  }
  return tree
}

function normalizeFolders(folders) {
  const seen = new Set()
  const walk = (list) =>
    list
      .filter((item) => isPlainObject(item))
      .map((item) => {
        const id = text(item.id)
        const name = normalizeFolderName(item.name)
        if (!id || !name || seen.has(id)) return null
        seen.add(id)
        return { id, name, children: Array.isArray(item.children) ? walk(item.children) : [] }
      })
      .filter(Boolean)
  return walk(folders)
}

function cloneFolders(folders) {
  return folders.map((folder) => ({ ...folder, children: cloneFolders(folder.children) }))
}

function cloneTree(tree) {
  return {
    version: VERSION,
    folders: {
      views: cloneFolders(tree.folders.views),
      symbols: cloneFolders(tree.folders.symbols),
      apis: cloneFolders(tree.folders.apis),
      models: cloneFolders(tree.folders.models)
    },
    placement: {
      views: { ...tree.placement.views },
      symbols: { ...tree.placement.symbols },
      apis: { ...tree.placement.apis },
      models: { ...tree.placement.models }
    },
    symbolCategoryNames: { ...tree.symbolCategoryNames }
  }
}

/** 目录 id：与条目引用（code）分开命名空间，避免用户把目录命名成某个资产的标识。 */
export function newFolderId(seed = '') {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return `f_${text(seed) || uuid}`
}

function siblings(folders, parentId) {
  if (!parentId) return folders
  const found = findFolder(folders, parentId)
  return found ? found.children : null
}

function findFolder(folders, id) {
  for (const folder of folders) {
    if (folder.id === id) return folder
    const found = findFolder(folder.children, id)
    if (found) return found
  }
  return null
}

/** 同级目录是否重名（忽略大小写）；重命名自己时排除自身。 */
export function folderNameTaken(folders, parentId, name, selfId = '') {
  const list = siblings(folders, parentId) ?? []
  const target = normalizeFolderName(name).toLowerCase()
  return list.some((folder) => folder.id !== selfId && folder.name.toLowerCase() === target)
}

/** 在指定目录下新建子目录；`parentId` 为空表示根目录。 */
export function createFolder(tree, root, { name, parentId = '', id = '' } = {}) {
  const next = cloneTree(tree)
  const folder = { id: id || newFolderId(), name: normalizeFolderName(name), children: [] }
  if (!folder.name) throw new Error('empty-folder-name')
  if (folderNameTaken(next.folders[root], parentId, folder.name))
    throw new Error('duplicate-folder')
  const list = siblings(next.folders[root], parentId)
  if (!list) throw new Error('missing-parent')
  list.push(folder)
  return { tree: next, folder }
}

export function renameFolder(tree, root, folderId, name) {
  const next = cloneTree(tree)
  const folder = findFolder(next.folders[root], folderId)
  if (!folder) throw new Error('missing-folder')
  const normalized = normalizeFolderName(name)
  if (!normalized) throw new Error('empty-folder-name')
  if (
    folderNameTaken(
      next.folders[root],
      parentIdOf(next.folders[root], folderId),
      normalized,
      folderId
    )
  )
    throw new Error('duplicate-folder')
  folder.name = normalized
  return next
}

/** 只保存分类或设备族目录的显示名称，图元的分类与归属仍按原始键解析。 */
export function renameSymbolCategory(tree, id, name) {
  const normalized = normalizeFolderName(name)
  if (!normalized) {
    throw new Error('empty-folder-name')
  }
  return {
    ...tree,
    symbolCategoryNames: { ...tree.symbolCategoryNames, [id]: normalized }
  }
}

function parentIdOf(folders, id, parentId = '') {
  for (const folder of folders) {
    if (folder.id === id) return parentId
    const found = parentIdOf(folder.children, id, folder.id)
    if (found !== null) return found
  }
  return null
}

/** 删除目录：子目录与条目都提升到它的上一级，不随目录一起消失，避免误删组织结果。 */
export function removeFolder(tree, root, folderId) {
  const next = cloneTree(tree)
  const parentId = parentIdOf(next.folders[root], folderId)
  if (parentId === null) return next
  const parent = parentId ? findFolder(next.folders[root], parentId) : null
  const list = parent ? parent.children : next.folders[root]
  const index = list.findIndex((folder) => folder.id === folderId)
  if (index < 0) return next
  const [removed] = list.splice(index, 1)
  list.splice(index, 0, ...removed.children)
  // 只有「直接挂在被删目录下」的条目需要跟着上移；子目录里的保持原位。
  // 上移到根层时删键而不是写空串，保证 placement 里不留悬空引用。
  for (const [code, id] of Object.entries(next.placement[root])) {
    if (id !== folderId) continue
    if (parentId) next.placement[root][code] = parentId
    else delete next.placement[root][code]
  }
  return next
}

/**
 * 把一个条目放进目录（`folderId` 为空则回到根）。
 *
 * 目标目录已不存在时也按「回根」处理：写进去只会留下永远解析不到的悬空引用。
 */
export function placeItem(tree, root, code, folderId) {
  const next = cloneTree(tree)
  const key = text(code)
  if (!key) return next
  const target = folderId ? findFolder(next.folders[root], folderId) : null
  if (target) next.placement[root][key] = target.id
  else delete next.placement[root][key]
  return next
}

/**
 * 从根到该目录的 id 链（含自己）；目录不存在返回空数组。
 *
 * 分栏视图的 `path` 就是这条链：宿主用它把「当前选中」还原成展开的列，
 * 不用再额外存一份「展开了哪些目录」。
 */
export function folderChain(tree, root, folderId) {
  const walk = (folders, trail) => {
    for (const folder of folders) {
      const next = [...trail, folder.id]
      if (folder.id === folderId) return next
      const found = walk(folder.children, next)
      if (found) return found
    }
    return null
  }
  return walk(tree?.folders?.[root] ?? [], []) ?? []
}

/** 条目所在目录的 id 链；不在目录里就是空数组。 */
export function itemChain(tree, root, code) {
  const key = text(code)
  if (!key) return []
  const folderId = tree?.placement?.[root]?.[key]
  return folderId ? folderChain(tree, root, folderId) : []
}

/** 条目在分栏里的完整选中路径（目录链 + 条目节点 id）。 */
export function itemPath(tree, root, code) {
  const key = text(code)
  if (!key) return []
  return [...itemChain(tree, root, key).map((id) => `folder:${id}`), `${root}:${key}`]
}

/**
 * 节点在分栏里的完整路径（祖先 id 链 + 自己）；不在树里返回空数组。
 *
 * 为什么不直接用 `itemPath`：那条只懂「目录层」，而图元条目外面还套着
 * 分类（`category:<cat>`）与设备族（`category:<cat>/<family>`）两层，
 * 是**按元数据算出来的**、不落库也不出现在 `tree.placement` 里。用 `itemPath`
 * 拼出来的路径会直接从根跳到条目，`resolvePath` 在根层找不到那一项就把整条路径
 * 丢掉（实测：点一个池体图元，左侧三栏瞬间塌回一栏、右侧列表还高亮着）。
 * 按「已经渲染出来的这棵树」反查祖先链，目录、分类、设备族三种层级一视同仁。
 */
export function nodeChain(nodes, id) {
  const target = text(id)
  if (!target) return []
  const walk = (list, trail) => {
    for (const node of list ?? []) {
      const next = [...trail, node.id]
      if (node.id === target) return next
      const found = walk(node.children, next)
      if (found) return found
    }
    return null
  }
  return walk(nodes ?? [], []) ?? []
}

/** 条目是否真的挂在某个现存目录下（`folder:` 节点才可重命名/删除）。 */
export function folderOfItem(tree, root, code) {
  const key = text(code)
  if (!key) return ''
  return tree?.placement?.[root]?.[key] ?? ''
}

/** 「移动到目录」按分栏顺序列出完整路径，方便搜索和区分同名目录。 */
export function folderOptions(tree, root, emptyLabel = '') {
  const options = [{ id: '', label: emptyLabel }]
  const walk = (folders, parentPath) => {
    for (const folder of folders) {
      const path = [...parentPath, folder.name]
      options.push({ id: folder.id, label: path.join(' / ') })
      walk(folder.children, path)
    }
  }
  walk(tree.folders[root] ?? [], [])
  return options
}

/**
 * 生成分栏节点。
 *
 * `items` 是当前根的条目（`{ code, label, category?, categoryLabel?, group?, groupLabel?, disabled? }`），
 * 已归属某个现存目录的条目出现在该目录里，其余留在根层；
 * 图元和模型素材在根层按分类自动分组。
 *
 * 分类节点的 id 由原始 `category` 键生成（`category:treatment`），显示名称不会改变它。
 * 同一分类里若有 ≥2 个非空 `group`，再插入一层设备族目录（`category:treatment/basin`）。
 * 分不分、按什么顺序，全由调用方决定（本文件里的标签与顺序都来自条目自己，不查词典）。
 */
export function buildExplorerNodes({ root, items = [], tree, uncategorizedLabel = '' }) {
  const folders = root === 'models' ? [] : (tree?.folders?.[root] ?? [])
  const placement = root === 'models' ? {} : (tree?.placement?.[root] ?? {})
  const categoryNames = root === 'symbols' ? (tree?.symbolCategoryNames ?? {}) : {}
  const byFolder = new Map()
  const loose = []
  const known = new Set()
  for (const folder of flattenFolders(folders)) known.add(folder.id)
  for (const item of items) {
    const folderId = placement[item.code]
    if (folderId && known.has(folderId)) {
      if (!byFolder.has(folderId)) byFolder.set(folderId, [])
      byFolder.get(folderId).push(item)
    } else loose.push(item)
  }
  const leaf = (item) => ({
    id: `${root}:${item.code}`,
    label: item.label,
    ...(item.disabled ? { disabled: true } : {}),
    data: {
      root,
      kind: item.kind ?? 'item',
      code: item.code,
      category: item.category ?? '',
      group: item.group ?? ''
    }
  })
  const folderNode = (folder) => ({
    id: `folder:${folder.id}`,
    label: folder.name,
    expandable: true,
    data: { root, kind: 'folder', folderId: folder.id },
    children: [...folder.children.map(folderNode), ...(byFolder.get(folder.id) ?? []).map(leaf)]
  })
  const nodes = folders.map(folderNode)
  if (root === 'symbols' || root === 'models') {
    // 按分类归堆；顺序就是条目顺序（调用方已按词典排好），本函数不再排序。
    const groups = new Map()
    for (const item of loose) {
      const key = text(item.category).trim()
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
    for (const [name, group] of groups) {
      const id = symbolCategoryNodeId(name)
      const categoryNode = {
        id,
        label: categoryNames[id] ?? (text(group[0]?.categoryLabel) || name || uncategorizedLabel),
        expandable: true,
        data: { root, kind: 'category', category: name },
        children: group.map(leaf)
      }
      const families = subfamiliesOf(group)
      // 没有设备族的条目（分类里那几条没声明 equipmentType 的）直接挂在分类下，
      // 不能因为分了子族就被漏掉。
      const ungrouped = group.filter((item) => !text(item.group))
      // 只有一个设备族的分类不插中间层：「阀门 › 阀门」是噪音，不是信息。
      if (families.length > 1) {
        categoryNode.children = [
          ...families.map((family) => {
            const familyId = symbolCategoryNodeId(name, family.key)
            return {
              id: familyId,
              label: categoryNames[familyId] ?? family.label,
              expandable: true,
              data: { root, kind: 'category', category: name, group: family.key },
              children: family.items.map(leaf)
            }
          }),
          ...ungrouped.map(leaf)
        ]
      }
      nodes.push(categoryNode)
    }
  } else {
    nodes.push(...loose.map(leaf))
  }
  return nodes
}

/** 转义路径分隔符，区分名称含斜杠的分类和设备族。 */
export function symbolCategoryNodeId(category, equipmentType = '') {
  const segment = (key) => key.replaceAll('%', '%25').replaceAll('/', '%2F')
  const categoryId = `category:${segment(category)}`
  return equipmentType ? `${categoryId}/${segment(equipmentType)}` : categoryId
}

/** 分类里的设备族：只收非空 `group`，顺序按条目出现顺序（调用方已排好）。 */
function subfamiliesOf(items) {
  const families = new Map()
  for (const item of items) {
    const key = text(item.group)
    if (!key) continue
    if (!families.has(key)) families.set(key, { key, label: text(item.groupLabel) || key, items: [] })
    families.get(key).items.push(item)
  }
  return [...families.values()]
}

function flattenFolders(folders) {
  const list = []
  const walk = (nodes) => {
    for (const node of nodes) {
      list.push(node)
      walk(node.children)
    }
  }
  walk(folders)
  return list
}

/** 某个目录（含子目录）里的条目 code；用于把「选中目录」翻译成列表筛选。 */
export function folderCodes(tree, root, folderId) {
  const folders = tree?.folders?.[root] ?? []
  const ids = new Set()
  const collect = (nodes) => {
    for (const node of nodes) {
      ids.add(node.id)
      collect(node.children)
    }
  }
  const target = findFolder(folders, folderId)
  if (!target) return []
  collect([target])
  return Object.entries(tree?.placement?.[root] ?? {})
    .filter(([, id]) => ids.has(id))
    .map(([code]) => code)
}
