/** 把一个资源的选项注册表钉在 `layout` 之外：给 `MetaTable` 与页面用的对外类型。 */
export type Row = Record<string, unknown>

export interface Metadata {
    code: string
    menu?: Record<string, unknown>
    option: Record<string, unknown>
    metadataEditable?: boolean
    permissions: { read: boolean; create: boolean; update: boolean; delete: boolean }
}

export interface State {
    code: string
    metadata: Metadata | null
    rows: Row[]
    loading: boolean
    error: string
    page: { currentPage: number; pageSize: number; total: number }
    search: Row
    sort: Row
    base: Row
    scope: Row
    extra: Row
    rawSearch: Row
    pick: Row
}

/** 控制器契约：`controller.mjs` 的返回值，CrudPanel 与壳页共用。 */
export interface Controller {
    select(code: string): Promise<void>
    load(): Promise<void>
    dispose(): void
    setBase(scope: Row): Promise<void>
    setExtra(filter: Row): Promise<void>
    pick(value: Row): Promise<void>
    focus(scope: Row, value: Row): Promise<void>
    save(row: Row, done?: () => void, stop?: () => void): Promise<void>
    update(row: Row, index: number, done?: () => void, stop?: () => void): Promise<void>
    remove(row: Row, index?: number, done?: () => void): Promise<void>
    search(value: Row, done?: () => void): Promise<void>
    reset(): Promise<void>
    sort(value: { prop: string; order: string | null }): Promise<void>
    current(page: number): Promise<void>
    size(size: number): Promise<void>
}
