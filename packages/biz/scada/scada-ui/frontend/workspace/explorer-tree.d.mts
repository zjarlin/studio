/** 分栏浏览的三个根：画面 / 图元 / 接口。 */
export const EXPLORER_ROOTS: readonly ['views', 'symbols', 'apis']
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
}

export interface ExplorerItem {
    code: string
    label: string
    category?: string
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
}) => import('@studio/common/components/finder/frontend').FinderNode[]

export const folderCodes: (tree: ExplorerTree, root: ExplorerRoot, folderId: string) => string[]
export const folderChain: (tree: ExplorerTree, root: ExplorerRoot, folderId: string) => string[]
export const itemChain: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string[]
/** 分栏选中路径：目录链的 `folder:` 节点 + 条目节点 id。 */
export const itemPath: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string[]
export const folderOfItem: (tree: ExplorerTree, root: ExplorerRoot, code: string) => string
