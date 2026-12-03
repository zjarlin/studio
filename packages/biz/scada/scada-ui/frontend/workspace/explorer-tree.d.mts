/**
 * 分栏浏览的四个根：画面 / 图元 / 接口 / 模型素材。
 *
 * `models` 没有租户目录（素材随包发布），但仍在名单里：图标栏与「当前根」共用一个
 * 联合类型，少一项会让 `shownRoot = 'models'` 这类赋值在模板里报错。
 */
export const EXPLORER_ROOTS: readonly ['views', 'symbols', 'apis', 'models']
export type ExplorerRoot = (typeof EXPLORER_ROOTS)[number]

export interface ExplorerFolder {
    id: string
    name: string
    children: ExplorerFolder[]
}

/** 落在 `layout.explorer` 的结构：目录树 + 条目归属（code → folderId）。 */
export interface ExplorerTree {
    version: number
    folders: Record<ExplorerRoot, ExplorerFolder[]>
    /** 条目引用；不存在 = 根层。 */
    placement: Record<ExplorerRoot, Record<string, string>>
    /** 分类与设备族目录的节点 id → 自定义显示名称。 */
    symbolCategoryNames: Record<string, string>
}

export interface ExplorerItem {
    code: string
    label: string
    /** 图元自带的分类键（原始值，不做展示用）；分类目录的 `id` 用它。 */
    category?: string
    /** 分类的展示名（宿主查词典得来）；缺省时分类目录直接用 `category`。 */
    categoryLabel?: string
    /** 分类内的设备族键；缺省表示这一条没有设备族。 */
    group?: string
    /** 设备族的展示名；缺省时子族目录直接用 `group`。 */
    groupLabel?: string
    kind?: string
    disabled?: boolean
}

export interface ExplorerFolderOption {
    id: string
    label: string
    depth: number
}

export const emptyExplorerTree: () => ExplorerTree
export const normalizeFolderName: (value: unknown) => string
export const normalizeExplorerTree: (value: unknown) => ExplorerTree
export const newFolderId: (seed?: string) => string
export const folderNameTaken: (
    folders: ExplorerFolder[],
    parentId: string,
    name: string,
    selfId?: string
) => boolean

export const createFolder: (
    tree: ExplorerTree,
    root: ExplorerRoot,
    options: { name: string; parentId?: string; id?: string }
) => { tree: ExplorerTree; folder: ExplorerFolder }
export const renameFolder: (
    tree: ExplorerTree,
    root: ExplorerRoot,
    folderId: string,
    name: string
) => ExplorerTree
export const renameSymbolCategory: (tree: ExplorerTree, id: string, name: string) => ExplorerTree
export const removeFolder: (
    tree: ExplorerTree,
    root: ExplorerRoot,
    folderId: string
) => ExplorerTree
export const placeItem: (
    tree: ExplorerTree,
    root: ExplorerRoot,
    code: string,
    folderId: string
) => ExplorerTree
export const folderOptions: (
    tree: ExplorerTree,
    root: ExplorerRoot,
    emptyLabel?: string
) => ExplorerFolderOption[]

/** 分栏节点 `id` 的三种前缀：`folder:` / `category:` / `<root>:`。 */
export const buildExplorerNodes: (options: {
    root: ExplorerRoot
    items?: ExplorerItem[]
    tree: ExplorerTree
    uncategorizedLabel?: string
}) => import('@zjarlin/finder').FinderNode[]

export const folderCodes: (tree: ExplorerTree, root: ExplorerRoot, folderId: string) => string[]
export const folderChain: (tree: ExplorerTree, root: ExplorerRoot, folderId: string) => string[]
export const itemChain: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string[]
/** 分栏选中路径：目录链的 `folder:` 节点 + 条目节点 id。 */
export const itemPath: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string[]
/**
 * 按**已渲染的树**反查节点祖先链（含节点自己）；不在树里返回空数组。
 *
 * 与 `itemPath` 的区别：分类（`category:<cat>`）与设备族（`category:<cat>/<family>`）
 * 来自资产元数据、不落库，`itemPath` 拼出来的路径会缺这两级。
 */
export const nodeChain: (
    nodes: import('@zjarlin/finder').FinderNode[],
    id: string
) => string[]
export const folderOfItem: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string
