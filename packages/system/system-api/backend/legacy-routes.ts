import type { LegacyRouteSpec } from '../shared/index.ts'

/**
 * Kotlin `CrudRouteOperation` 的取值。
 *
 * 用字符串字面量而不是枚举：这张表要能直接对照
 * `site.addzero.platform.crud.routing.enums.CrudRouteOperation` 逐字读，
 * 中间隔一层编号会让「契约里写的是 DELETE_LIST，我传的是 DELETE」这种错误
 * 只能靠运行时才发现。
 */
export type CrudOperation =
  | 'CREATE'
  | 'UPSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'DELETE_LIST'
  | 'GET'
  | 'PAGE'
  | 'SIMPLE_LIST'
  | 'LIST_BY_CONDITION'

/**
 * `CrudController.registerCrudOperations` 里 `SIMPLE_LIST_PATHS` 的六个别名。
 *
 * 六个都要声明：`/list` 是旧 Avue 页面用的、`/list-all-simple` 是选择器用的。
 * 少声明一个的症状不是 404 —— 而是那条路径在 Kotlin 侧本来存在、于是匿名
 * 探测在 TS 与 JVM 上给出不同状态（401 对 404），把端点表泄露成「没实现」。
 *
 * `list-by-condition` **同时**出现在这里和下面的 `LIST_BY_CONDITION`：
 * Kotlin 里 `get(path)` 与 `post("/list-by-condition")` 是两个独立路由。
 */
export const SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list',
  '/list',
  '/list-all',
  '/list-by-condition',
  '/list-simple',
  '/list-all-simple',
]

/**
 * `CrudExcelController` 的三个端点。
 *
 * 与 CRUD 分开是因为 Kotlin 侧它们是两套开关：`excel.spec.exportEnabled` 与
 * `excel.spec.importEnabled`。role 只有导出、dept 一个都没有，混成一个 `excel: true`
 * 会让「role 能导模板」这种错误在类型上合法。
 */
export interface LegacyExcelSpec {
  /** `GET /export-excel`。 */
  readonly exportEnabled?: boolean
  /** `GET /get-import-template` + `POST /import`。 */
  readonly importEnabled?: boolean
}

/**
 * 一份 CRUD 端点表的**文档元数据**：资源中文名 + 接口库分栏名。
 *
 * ## 为什么只给「对象」，动作由词表补
 *
 * 九个 CRUD 操作加三条 Excel 的**动作**在所有资源上都一样（新建 / 分页查询 / 导出…），
 * 变的只有对象（岗位 / 角色 / 部门…）。让每个调用点写十二句话，等于把同一份动作词表
 * 抄十几遍，而抄错一个字不是编译错误 —— 是某个资源的卡片标题写成「新建角色」。
 * 所以动作词表只有一份（{@link crudDetailOf} 里的那张），调用点只给对象名。
 *
 * ## `displayName` 是显示名，不是路径末段
 *
 * `/infra/api-access-log` 的末段是 `api-access-log`，直接拼进标题就是
 * 「分页查询 api-access-log」。这里要的是中文名（`API 访问日志`）。
 */
export interface LegacyCrudMetadata {
  /** 资源中文名，进每条端点的 `summary`（「新建岗位」「分页查询岗位」）。 */
  readonly displayName: string
  /**
   * 接口库分栏名（OpenAPI `tags`）。
   *
   * 分栏要**少而稳定**：`/system/*` 的十六个 Controller 不等于十六个分栏，
   * 按领域归组（系统用户 / 系统权限 / 日志 / 字典 / 基础设施…），
   * 同一包同一领域用同一个词 —— 一端点一个分栏会把侧边栏打散成五百项。
   */
  readonly tag: string
}

/**
 * 十二条 CRUD 端点的动作词表：`summary` = 动作 + 对象。
 *
 * 六个别名**不**各写一句：它们与 `page` 是同一件事的不同入口（旧 Avue 页面用
 * `/list`、选择器用 `/list-all-simple`），逐条编一句「查询岗位（别名 list-all-simple）」
 * 只会让接口库里出现六个叫法不同的同一张卡片。
 */
const CRUD_SUMMARIES: Readonly<Record<CrudOperation, (name: string) => string>> = {
  CREATE: (name) => `新建${name}`,
  UPSERT: (name) => `新建或更新${name}`,
  UPDATE: (name) => `修改${name}`,
  DELETE: (name) => `删除${name}`,
  DELETE_LIST: (name) => `批量删除${name}`,
  GET: (name) => `按主键查询${name}`,
  PAGE: (name) => `分页查询${name}`,
  SIMPLE_LIST: (name) => `查询${name}列表`,
  LIST_BY_CONDITION: (name) => `按条件查询${name}`,
}

/** Excel 三条的动作词表；与 CRUD 分开是因为它们属于另一套开关（见 {@link LegacyExcelSpec}）。 */
const EXCEL_SUMMARIES = {
  EXPORT: (name: string) => `导出${name} Excel`,
  TEMPLATE: (name: string) => `下载${name}导入模板`,
  IMPORT: (name: string) => `导入${name}`,
} as const

/**
 * 一条端点的文档字段，直接喂给 `createRoutePlugin` 的 `{ detail }`。
 *
 * `tags` 声明成**可变** `string[]` 而不是 `readonly string[]`：这个对象会被并进
 * Elysia 自己的 `DocumentDecoration`（`detail?: DocumentDecoration`），那一侧写的是
 * `tags?: string[]`。只读数组不能赋给可变数组（TS4104 方向的失败），于是 33 处
 * `{ detail: crudDetailOf(...) }` 全部编译失败，报错指向的是路由注册行、
 * 看起来像「路由表形状变了」。`RouteSpec.tags` 仍是 `readonly string[]` ——
 * 消费侧只读，生产侧给可变数组，两边都成立。
 */
export interface LegacyRouteDetail {
  readonly summary: string
  readonly tags: string[]
}

/**
 * 一条通用 CRUD 端点的文档字段。
 *
 * 用途唯一：让各功能包里那几个「一个 `writeEndpoints()` 装五个模型」的辅助函数
 * 不再各写一份动作词表 —— 它们只有模型名不同，动作完全相同。
 *
 * ```ts
 * .post('/create', handler, { detail: crudDetailOf({ displayName: '岗位', tag: DOC_TAG }, 'CREATE') })
 * ```
 */
export function crudDetailOf(
  metadata: LegacyCrudMetadata,
  operation: CrudOperation,
): LegacyRouteDetail {
  return {
    summary: CRUD_SUMMARIES[operation](metadata.displayName),
    tags: [metadata.tag],
  }
}

/** Excel 三条的同一件事（`export-excel` / `get-import-template` / `import`）。 */
export function excelDetailOf(
  metadata: LegacyCrudMetadata,
  action: keyof typeof EXCEL_SUMMARIES,
): LegacyRouteDetail {
  return {
    summary: EXCEL_SUMMARIES[action](metadata.displayName),
    tags: [metadata.tag],
  }
}

/**
 * 拼一条 CRUD Controller 在 Kotlin 侧真实注册的全部 `(方法, 路径)`。
 *
 * `metadata` 缺省时，条目与引入它之前**逐字节相同**（没有 `summary`，也没有 `tags`）：
 * `RouteSpec` 的约定是「文档字段只在声明时出现」，多份用例对这些表做逐字断言，
 * 塞一个 `summary: undefined` 进去会让它们红成「路由表变了」。
 *
 * 现有调用点（`system-logger` / `system-message` / `system-user` / `system-post`）
 * 拿这些常量只回答「应该有哪几条端点」，不参与路由装配；它们现在给了元数据，
 * 是为了让**同一张表**在「端点账」与「接口文档」两处读到同一个名字。
 */
export function crudRouteSpecs(
  routeKey: string,
  options: {
    readonly operations: readonly CrudOperation[]
    readonly excel?: LegacyExcelSpec
    readonly metadata?: LegacyCrudMetadata
  },
): readonly LegacyRouteSpec[] {
  const enabled = new Set(options.operations)
  const specs: LegacyRouteSpec[] = []
  const add = (operation: CrudOperation, method: string, suffix: string): void => {
    if (enabled.has(operation)) {
      specs.push(withDetail(`${routeKey}${suffix}`, method, options.metadata === undefined
        ? undefined
        : crudDetailOf(options.metadata, operation)))
    }
  }
  add('CREATE', 'POST', '/create')
  add('UPSERT', 'POST', '/upsert')
  add('UPDATE', 'PUT', '/update')
  add('DELETE', 'DELETE', '/delete')
  add('DELETE_LIST', 'DELETE', '/delete-list')
  add('GET', 'GET', '/get')
  add('PAGE', 'GET', '/page')
  if (enabled.has('SIMPLE_LIST')) {
    for (const alias of SIMPLE_LIST_ALIASES) {
      specs.push(withDetail(`${routeKey}${alias}`, 'GET', options.metadata === undefined
        ? undefined
        : crudDetailOf(options.metadata, 'SIMPLE_LIST')))
    }
  }
  add('LIST_BY_CONDITION', 'POST', '/list-by-condition')
  if (options.excel?.exportEnabled === true) {
    specs.push(withDetail(`${routeKey}/export-excel`, 'GET', options.metadata === undefined
      ? undefined
      : excelDetailOf(options.metadata, 'EXPORT')))
  }
  if (options.excel?.importEnabled === true) {
    specs.push(withDetail(`${routeKey}/get-import-template`, 'GET', options.metadata === undefined
      ? undefined
      : excelDetailOf(options.metadata, 'TEMPLATE')))
    specs.push(withDetail(`${routeKey}/import`, 'POST', options.metadata === undefined
      ? undefined
      : excelDetailOf(options.metadata, 'IMPORT')))
  }
  return specs
}

/** 一条端点 + （有元数据时）它的文档字段；`detail` 缺省时一个键都不多写。 */
function withDetail(
  path: string,
  method: string,
  detail: LegacyRouteDetail | undefined,
): LegacyRouteSpec {
  return detail === undefined ? { method, path } : { method, path, ...detail }
}
