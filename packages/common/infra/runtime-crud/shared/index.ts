/**
 * 运行期 CRUD 功能包的对外契约。
 *
 * 这里回答三件事：
 *   1. 后端 `runtime_resource(code, definition)` 的元数据长什么样；
 *   2. 资源清单（`/runtime-crud/resources`）长什么样；
 *   3. 页面能向它要什么——`RuntimeCrudService` 抽象类就是页面唯一认识的入口。
 *
 * 传输层是宿主的装配细节：默认实现在 `shared/api.ts`（`@inject(HOST_REQUEST_CLIENT)`），
 * 换数据源（内存桩、源码图元沙箱的固定端点适配器）只换 provider，页面一行不改。
 */

/** Avue 表单/表格的一行：字段由后端元数据决定，未知字段原样保留。 */
export type Row = Record<string, unknown>

/** 元数据里的一列：`prop` 是主键，`search` 决定它是否进查询栏。 */
export interface MetadataField {
  prop: string
  label?: string
  search?: boolean
  /**
   * 查询操作符。不写就是等值，写了才按后缀改写查询键。
   *
   * 由控制器读 `option.column[].searchOperator`，Avue 自己不认这个字段，
   * 所以它对渲染没有影响，只是把「这一列该怎么查」声明在数据里而不是页面里。
   */
  searchOperator?: MetadataSearchOperator
  [key: string]: unknown
}

/**
 * 查询操作符词表，与后端 `page()` 的后缀解析逐字对应。
 *
 * `like` 只给文本列、`gte` / `lte` 给区间、`in` 给集合；写错的值会被控制器忽略
 * （保持等值），不会变成一次「猜出来的」查询。
 */
export type MetadataSearchOperator = 'like' | 'gte' | 'lte' | 'in'

/**
 * 一份资源定义（`runtime_resource.definition` 的解析结果）。
 *
 * `option` 原样交给 Avue 解释，所以只约束“必须是对象”与 `option.column` 的形状；
 * 字段本身多到无法穷举，也不该在这里穷举——Avue 的 schema 就是契约。
 */
export interface MetadataDocument {
  code?: unknown
  option?: {
    column?: MetadataField[]
    [key: string]: unknown
  }
  [key: string]: unknown
}

/** 资源权限位：写操作前再判一次，无权限不发请求。 */
export interface RuntimeResourcePermissions {
  read: boolean
  create: boolean
  update: boolean
  delete: boolean
}

/** 单个资源的元数据：列/表单定义 + 权限位。 */
export interface RuntimeResourceMetadata {
  code: string
  menu?: Record<string, unknown>
  option: Record<string, unknown>
  metadataEditable?: boolean
  permissions: RuntimeResourcePermissions
}

/** 资源清单条目：宿主会把 `menu` 遍历成侧边菜单，页面组件统一复用 RuntimeData。 */
export interface RuntimeResourceEntry {
  code: string
  label: string
  metadataEditable?: boolean
  menu?: {
    name?: string
    path?: string
    parent?: string
    icon?: string
    sort?: number
    visible?: boolean
  }
}

/** 列表接口的一页；`total` 可能是 Long 序列化后的字符串。 */
export interface RuntimeCrudPage {
  list: Row[]
  total: number | string
}

/**
 * 运行期数据页的数据入口。
 *
 * 语义都是「对哪个资源做什么」，不带任何端点：固定前缀 `/runtime-crud`、
 * `code` 的路径编码、主键走 query 都是 `shared/api.ts` 的实现细节。
 */
export abstract class RuntimeCrudService {
  /** 可访问的资源清单（同时是宿主侧边菜单的来源）。 */
  abstract listResources(): Promise<RuntimeResourceEntry[]>

  /** 取某个资源的元数据；`code` 不一致或缺少 `option`/`permissions` 视为无效。 */
  abstract metadata(code: string): Promise<RuntimeResourceMetadata>

  /** 列表：`params` 已合并搜索、排序与分页。 */
  abstract page(code: string, params: Record<string, unknown>): Promise<RuntimeCrudPage>

  abstract create(code: string, data: Row): Promise<void>

  abstract update(code: string, data: Row): Promise<void>

  /** 删除：主键按 `option.rowKey ?? 'id'` 取。 */
  abstract remove(code: string, id: unknown): Promise<void>

  /** 读资源定义原文（元数据编辑器先取回再改）。 */
  abstract definition(code: string): Promise<{ code?: string; definition?: string }>

  /** 写回资源定义；后端会校验 JSON、资源编码、表名与字段。 */
  abstract saveDefinition(code: string, definition: MetadataDocument): Promise<void>
}
