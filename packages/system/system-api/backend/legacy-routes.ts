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

/** 拼一条 CRUD Controller 在 Kotlin 侧真实注册的全部 `(方法, 路径)`。 */
export function crudRouteSpecs(
  routeKey: string,
  options: {
    readonly operations: readonly CrudOperation[]
    readonly excel?: LegacyExcelSpec
  },
): readonly LegacyRouteSpec[] {
  const enabled = new Set(options.operations)
  const specs: LegacyRouteSpec[] = []
  const add = (operation: CrudOperation, method: string, suffix: string): void => {
    if (enabled.has(operation)) {
      specs.push({ method, path: `${routeKey}${suffix}` })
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
      specs.push({ method: 'GET', path: `${routeKey}${alias}` })
    }
  }
  add('LIST_BY_CONDITION', 'POST', '/list-by-condition')
  if (options.excel?.exportEnabled === true) {
    specs.push({ method: 'GET', path: `${routeKey}/export-excel` })
  }
  if (options.excel?.importEnabled === true) {
    specs.push({ method: 'GET', path: `${routeKey}/get-import-template` })
    specs.push({ method: 'POST', path: `${routeKey}/import` })
  }
  return specs
}
