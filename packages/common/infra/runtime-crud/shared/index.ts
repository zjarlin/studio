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

/** Avue 列级叠加：按列 `prop` 覆盖控件类型、字典等，页面只声明契约表达不了的部分。 */
export type ColumnPatch = Record<string, Record<string, unknown>>

/** 元数据编辑器的三个页签。 */
export type MetadataTab = 'basic' | 'fields' | 'json'

/**
 * Avue `Form` 暴露给本仓的两个方法。
 *
 * Avue 的类型声明把 `Form` 写成 `Component`，`InstanceType` 展不开；这里只声明
 * 真正调用的两个方法，由 Avue 的 `initFormMethods` 在挂载后转发。
 */
export interface AvueFormInstance {
  validate(callback?: (valid: boolean, fields: unknown) => void): Promise<boolean>
  clearValidate(): void
}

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
 * 资源清单条目：宿主会把 `menu` 遍历成侧边菜单，页面组件统一复用 RuntimeData。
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
 * 登记清单的一行：`GET /runtime-crud/tables` 的 `tables[]`。
 *
 * 三个布尔位是**互斥的语义**，不是三份判据：
 *
 * | 位 | 含义 |
 * | --- | --- |
 * | `registrable: true` | 草案提交得过去（复合主键 / 无主键 / 主键就是租户列的都是 `false`） |
 * | `registered: true` | 已经有资源登记了；`code` 是那条登记的编码 |
 * | `reason` | 只在 `registrable: false` 时出现，**就是**草案里那条 `error` 的原文 |
 *
 * 只回答「能不能」，不回答「该不该」：不能登记的表照样列出来并给 `reason`，
 * 因为「这张表为什么不能登记」本身就是用户要看的信息。
 */
export interface RegistrableTable {
  table: string
  /** 已登记时是资源编码；未登记时缺席。 */
  code?: string
  registered: boolean
  registrable: boolean
  /** 不能登记的原因（草案里那条 `error` 的原文）。 */
  reason?: string
  columnCount: number
  /** 单列主键列名；无主键表缺席。 */
  keyColumn?: string
}

/** `GET /runtime-crud/registration/draft` 的一条问题。 */
export interface RegistrationProblem {
  code: string
  severity: 'error' | 'warning' | 'info'
  /** 指向哪一列（列级问题才有）。 */
  column?: string
  message: string
}

/** 内省出来的一列（表单要给用户看「库里到底有什么」）。 */
export interface RegistrationColumn {
  name: string
  dataType: string
  nullable: boolean
  default: string | null
  primary: boolean
  generated: boolean
  generatedAlways: boolean
}

/**
 * 一份登记草案：`definition` 可以直接提交给 `runtime_resource`，
 * `problems` 是这份登记当前的全部问题（表单要一次显示完，不是报第一个）。
 *
 * `excluded` 是被自动排除的列（租户列）：它们不登记为用户字段、不进响应。
 */
export interface RegistrationDraft {
  code: string
  definition: MetadataDocument & Record<string, unknown>
  schema: { table: string; columns: RegistrationColumn[] }
  excluded: string[]
  problems: RegistrationProblem[]
}

/**
 * 一条已有登记的原文。
 *
 * `definition` 是**字符串**（登记表那一列是 `text`，存的是 JSON 原文），
 * 不是解析好的对象 —— 让调用方自己 `JSON.parse` 才能在语法坏掉时给出
 * 「坏在哪」而不是「undefined 不是对象」。
 */
export interface RegistrationRecord {
  /** 有登记时是资源编码。 */
  code?: string
  /** 登记表里那一列 JSON 原文。 */
  definition?: string
}

/**
 * 「零代码登记」的入口 —— 与 CRUD 六个端点分开放。
 *
 * 为什么单列一个契约面：前三条**没有被登记的资源**可以调（它们回答的正是
 * 「该登记成什么」），而 CRUD 六个端点每一条都要先有一条登记。把它们塞进
 * `RuntimeCrudService` 会让「页面对哪个资源做什么」这句话出现例外。
 *
 * 后两条（`definition` / `saveDefinition`）是「登记完之后要改它」的那一段：
 * 它们操作的是**登记表本身**，语义上属于登记而不是数据页。
 */
export abstract class RuntimeRegistrationService {
  /** 库里有哪些表、哪些能登记、哪些已登记。 */
  abstract listTables(): Promise<RegistrableTable[]>

  /** 一张表该登记成什么样（`definition` 草案 + 全部问题）。 */
  abstract draft(table: string, options?: { code?: string }): Promise<RegistrationDraft>

  /**
   * 把草案落成一条登记。
   *
   * 走的是 `runtime_resource` 这条**普通资源**的 `create`（它自己就是一张登记过的表），
   * 不另开端点 —— 于是「登记」与「删登记」用的是同一套权限位与同一份校验。
   */
  abstract register(code: string, definition: MetadataDocument): Promise<void>

  /** 撤销一条登记（对 `runtime_resource` 发 `DELETE`）。 */
  abstract unregister(code: string): Promise<void>

  /**
   * 读一条**已有**登记的 definition 原文。
   *
   * ## 为什么这条必须在这里，而不是「去数据页的元数据对话框里改」
   *
   * 那条路径在代码里是真的（`RuntimeCrud.vue` 的 `openMetadataEditor`），但它要求
   * 用户先**在侧边菜单里找到那张表的数据页** —— 而权限点全空的登记压根不会出现在
   * 菜单里（`/resources` 只发调用方有读权限的资源，空权限点是「永远拒绝」）。
   *
   * 于是「登记成功但看不见」这一格，在登记页上没有任何出口：列表里它标着
   * `registered` 且能撤销，但用户真正想做的（把权限点填上、让它出现）做不到。
   * 这条端点让登记页能把它读回来、在同一个表单里改。
   *
   * 走的是 `runtime_resource` 这条普通资源的 `page`（按 `code` 过滤），
   * 不另开端点：那条路径的租户与权限判据与删登记完全一致。
   */
  abstract definition(code: string): Promise<RegistrationRecord>

  /** 把一份改过的 definition 写回已有登记（对 `runtime_resource` 发 `PUT update`）。 */
  abstract saveDefinition(code: string, definition: MetadataDocument): Promise<void>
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
