/**
 * 运行期 CRUD 功能包的对外契约。
 *
 * 这里回答三件事：
 *   1. 后端 `runtime_resource(code, definition)` 的元数据长什么样；
 *   2. 资源清单（`/runtime-crud/resources`）长什么样；
 *   3. 页面能向它要什么——`RuntimeCrudService` 抽象类就是页面唯一认识的入口。
 *
 * 传输层是宿主的装配细节：默认实现在 `shared/api.ts`（`@inject(EDEN_CLIENT)`），
 * 换数据源（内存桩、源码图元沙箱的固定端点适配器）只换 provider，页面一行不改。
 */

/** Avue 表单/表格的一行：字段由后端元数据决定，未知字段原样保留。 */
export type Row = Record<string, unknown>

/**
 * 列级叠加：按列 `prop` 覆盖 Avue 的列配置。
 *
 * 运行时 CRUD 的列由后端元数据决定，页面只在少数列上做局部改写（下拉选项、
 * 只读、隐藏等），不再在每个表单里各写一份列配置覆盖类型。
 */
export type ColumnPatch = Record<string, Record<string, unknown>>

/** 元数据编辑器的三个页签。 */
export type MetadataTab = 'basic' | 'fields' | 'json'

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
    /**
     * 静态过滤：这一页永远只看这些行（例如 `{ "deleted": 0 }`）。
     *
     * 与查询栏的 `search` 是两件事：`search` 是用户临时输入的，`base` 是页面事实。
     * 它由控制器并入每一次 `page`，并在**新建**时并进提交体 —— 否则新建出来的行
     * 不满足这份过滤条件，建完就从列表里消失（`deleted: 1` 那类静默故障的形状）。
     */
    base?: Record<string, unknown>
    /**
     * 左树右表：给「父表 + 子表」形状的页面用的布局声明。
     *
     * ```json
     * { "resource": "dict_type", "labelProp": "name", "valueProp": "type",
     *   "filterProp": "dictType", "title": "字典类型", "query": { "deleted": 0 },
     *   "search": { "parent": ["name"], "child": ["label"] } }
     * ```
     *
     * 左树取 `resource` 的一页（按 `labelProp` 升序），选中节点后用 `filterProp` +
     * `valueProp` 作为右表的动态过滤。没有这个键就是普通的单表 CRUD。
     *
     * `search` 声明左树搜索框存在、以及它同时搜父表与子表的哪些字段（两侧都用
     * `prop__like`，所以只允许文本列）。它决定的是**取数**：有关键词时左树换成
     * 「父表命中 ∪ 子表命中挂到父节点」；没有关键词就回到整树。父节点与命中的
     * 子节点都能点，前者是换范围、后者是「范围 + 只看这一行」。
     *
     * 解析与合并规则在 `frontend/split-search.mjs`（纯 `.mjs`，可被 `node --test` 直测）。
     */
    split?: Record<string, unknown>
    [key: string]: unknown
  }
  [key: string]: unknown
}

/**
 * 左树右表布局（`option.split`）**解析后**的形状。
 *
 * 元数据里写的是 `Record<string, unknown>`（Avue 那边不穷举字段），页面把它收窄成
 * 这个形状才能安全读 `filterProp` / `query`。默认值（`labelProp` → `name`、
 * `valueProp` → `id`、`filterProp` → `''`）由解析处补，形状本身只描述「已补齐」。
 *
 * 住 `shared/` 而不是 `.vue`：它是元数据契约的一半，与 `MetadataDocument` 同级；
 * 页面内声明会被 `vue-type-declaration` 门禁判违规。
 */
export interface RuntimeSplitOption {
  /** 左树的资源编码（一般就是父表，例如 `dict_type`）。 */
  resource: string
  labelProp: string
  valueProp: string
  /** 右表按哪个字段过滤；空串 = 不按父节点过滤（只做静态 `query`）。 */
  filterProp: string
  /** 左树自己的静态过滤。 */
  query: Row
  /** 左树标题（缺省用组件词条「上级分类」）。 */
  title: string
  /** 原样的 `search` 声明；解析交给 `frontend/split-search.mjs`。 */
  search: unknown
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

/**
 * 资源清单条目：宿主会把 `menu` 遍历成侧边菜单，页面组件统一是 `RuntimeResourcePage`
 * （`resource/index`，只读菜单行透传的 `runtimeResource`）。
 *
 * 上级只有 `parentPath`（绝对路径，形如 `/infra`）。旧的 `parent`（目录中文名）已退役：
 * 按名字匹配意味着改一次目录名就让所有资源掉到顶层，且自建目录的 URL 取决于遍历顺序。
 */
export interface RuntimeResourceEntry {
  code: string
  label: string
  metadataEditable?: boolean
  menu?: {
    name?: string
    path?: string
    /** 上级目录的**绝对路径**；缺省 = 顶层。 */
    parentPath?: string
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
 * 契约表单元数据的**读**入口（`/system/contract/form-option`）。
 *
 * 与 `RuntimeCrudService` 是两个面：那个回答「一张已登记的表怎么增删改查」，
 * 这个只回答「一张契约表该长什么样」。手写业务页（字段仍是契约里那几列，
 * 但提交走自己的 Service）因此不需要为了一个表单去登记 `runtime_resource`。
 *
 * 放在本包而不是某个业务包：它是 Avue 元数据的通用读取，任何功能页都会用；
 * 而本包已经拥有「Avue option 怎么解释」的全部知识（`install.ts`、
 * `RuntimeCrud.vue`、`form-option.mjs`）。
 */
export abstract class ContractFormService {
  /** `modelCode` 是契约的模型码（`iotPushRecipient`），不是路径或类名。 */
  abstract formOption(modelCode: string): Promise<ContractFormOption>
}

/** 一条表单列（后端投影出来的形状，未知键原样保留给 Avue）。 */
export interface ContractFormColumn extends Record<string, unknown> {
  prop: string
  label?: string
  order?: number
}

/** 一份契约表单元数据；`option` 直接交给 `MetadataForm` 的 `option` prop。 */
export interface ContractFormOption {
  modelCode: string
  displayName: string
  option: { column: ContractFormColumn[] } & Record<string, unknown>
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

  /**
   * 按登记里声明的业务写路径发请求（`option.writePath`）。
   *
   * 可选方法：源码图元沙箱只允许五条固定资源接口，没有第二条传输通道，
   * 所以那边的实现不提供它 —— 控制器在没有这个方法时回退到
   * `create/update/remove`，行为与之前完全一致。
   */
  writeByPath?(method: 'POST' | 'PUT' | 'DELETE', path: string, data?: Row): Promise<void>

  /** 读资源定义原文（元数据编辑器先取回再改）。 */
  abstract definition(code: string): Promise<{ code?: string; definition?: string }>

  /** 写回资源定义；后端会校验 JSON、资源编码、表名与字段。 */
  abstract saveDefinition(code: string, definition: MetadataDocument): Promise<void>
}
