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
 * | 读写 | 读 + 写 | 各操作的业务内核 | **只读**元数据（按需查字典） |
 *
 * 它不并入 CRUD Controller：那条的端点是「按契约逐表注册」的循环，而这一条是
 * **跨表**的一次查询（`modelCode` 是入参）。塞进循环会让 18 个基址各多出一条
 * 同义端点，而调用方还得先知道表属于哪个基址。
 *
 * ## 鉴权
 *
 * `createRoutePlugin` 自动给非匿名路由装上鉴权切面，所以这里不写鉴权 —— 匿名访问
 * 在进处理器之前就回 401。该路径不在 JVM 的匿名矩阵里，不要往那份矩阵加条目。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ApiController, createRoutePlugin, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { ContractFormService } from '../service/contract-form.ts'

/** 诊断用的基址（真实路径是 `/system/contract`，与 `ContractCrudController` 的基址不重叠）。 */
export const CONTRACT_FORM_ROUTE_KEY = '/system/contract'

/**
 * 表单元数据投影。
 *
 * 目录在**服务的方法里**读，不在构造函数里读：本容器的目录 token 由宿主的
 * 编译期插件绑定，Controller 构造不应把“目录是否已经可用”变成另一条隐式时序。
 */
@Single(ApiController)
export class ContractFormController extends ApiController {
  readonly routeKey = CONTRACT_FORM_ROUTE_KEY

  override readonly routeApp: AnyElysia = createRoutePlugin<HttpContext>(
    CONTRACT_FORM_ROUTE_KEY,
    (app) => {
      defineRuntimeRoutes(app)
        .get('/form-option', async ({ request }) => {
          const modelCode = new URL(request.url).searchParams.get('modelCode') ?? ''
          return this.forms.formOption(modelCode)
        }, { summary: '查询契约表单元数据', tags: ['系统'] })
      return app
    },
  )

  constructor(@inject(ContractFormService) private readonly forms: ContractFormService) {
    super()
  }
}
