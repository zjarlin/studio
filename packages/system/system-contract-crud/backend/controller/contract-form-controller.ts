/**
 * 契约**表单元数据**端点：`GET /system/contract/form-option?modelCode=…`。
 *
 * ## 为什么要有它
 *
 * 契约已经写清了每张表「哪些字段上表单、哪个必填、控件是什么、顺序怎么排」，
 * 但那是 `route_config.properties` 的原始形状（`formControl` 是契约词表、
 * `orderNo` 是升序）。页面要的是 Avue 的 `option.column[]`。这条端点就是那一次
 * 翻译：**后端出一份数据，所有手写表单页共享**，而不是每个页面各抄一遍字段表。
 *
 * ## 与两条既有 Controller 的分工
 *
 * | | `ContractCrudController` | `ContractOperationController` | 本 Controller |
 * | --- | --- | --- | --- |
 * | 端点来源 | `enabledOperations` | `customOperations` | 固定一条元数据查询 |
 * | 端点表 | 每张表九条标准 CRUD | 每条自定义操作 | 单条 `/form-option` |
 * | 读写 | 读 + 写 | 各操作的业务内核 | **只读**，不碰数据库 |
 *
 * 它不并入 CRUD Controller：那条的端点是「按契约逐表注册」的循环，而这一条是
 * **跨表**的一次查询（`modelCode` 是入参）。塞进循环会让 17 个基址各多出一条
 * 同义端点，而调用方还得先知道表属于哪个基址。
 *
 * ## 鉴权
 *
 * `defineRouteApp` 自动给非匿名路由装上鉴权切面，所以这里不写鉴权 —— 匿名访问
 * 在进处理器之前就回 401。该路径不在 JVM 的匿名矩阵里，不要往那份矩阵加条目。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ApiController, defineRouteApp, type RouteApp } from '@zjarlin/platform-http/backend'
import { ContractCatalogHolder } from '../contract-snapshot.ts'
import { formOptionOf, type ContractFormOption } from '../model/contract-form.ts'

/** 诊断用的基址（真实路径是 `/system/contract`，与 `ContractCrudController` 的基址不重叠）。 */
export const CONTRACT_FORM_ROUTE_KEY = '/system/contract'

/**
 * 表单元数据投影。
 *
 * 快照在**处理器里**读（`this.snapshot.catalog`），不在构造函数里读：`@Single`
 * 的类是 eager 实例化的，而快照由宿主的编译期插件在更晚的阶段绑定 ——
 * 构造期读会让整个 `getAll(ApiController)` 抛错，症状是整站 404。
 */
@Single(ApiController)
export class ContractFormController extends ApiController {
  readonly routeKey = CONTRACT_FORM_ROUTE_KEY

  override readonly routeApp: RouteApp<HttpContext> = defineRouteApp<HttpContext>(
    CONTRACT_FORM_ROUTE_KEY,
    (app) => app.get('/form-option', ({ request }) => this.formOptionOf(request), {
      detail: { summary: '查询契约表单元数据', tags: ['系统'] },
    }),
  )

  constructor(@inject(ContractCatalogHolder) private readonly snapshot: ContractCatalogHolder) {
    super()
  }

  /** `?modelCode=` 必填；模型不在目录里是 404（契约缺失 ≠ 非法请求）。 */
  private formOptionOf(request: Request): ContractFormOption {
    const modelCode = new URL(request.url).searchParams.get('modelCode')?.trim() ?? ''
    if (modelCode === '') {
      throw platformError('validation', '缺少模型编码')
    }
    const spec = this.snapshot.catalog.get(modelCode)
    if (spec === undefined) {
      throw platformError('notFound', `契约模型 ${modelCode} 不存在`)
    }
    return formOptionOf(spec)
  }
}
