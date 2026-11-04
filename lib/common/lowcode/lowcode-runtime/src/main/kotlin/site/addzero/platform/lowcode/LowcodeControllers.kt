package site.addzero.platform.lowcode

import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import org.koin.mp.KoinPlatform
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.crud.routing.controller.installCrudOperations
import site.addzero.platform.inject.getGenericBean
import site.addzero.platform.inject.requireGenericTypeArguments
import site.addzero.platform.web.Controller
import site.addzero.platform.web.platformObjectMapper

/** 统一装配单个实体的可组合 Controller 能力。 */
interface LowcodeEntityController<E : Any> : Controller, LowcodeContractProvider {
    val service: IService<E>

    val enabledCrudOperations: Set<CrudRouteOperation>
        get() = emptySet()

    val excelOperations: CrudExcelOperations?
        get() = null

    override val contract: LowcodeRestContract
        get() = service.contract

    override fun install(route: Route) {
        route.route(routeKey) {
            installCrud()
            installCapabilities()
            installEndpoints()
        }
        contract.aliasPaths.forEach { aliasPath ->
            route.route(aliasPath) {
                installCrud()
                installCapabilities()
                installEndpoints()
            }
        }
    }

    fun Route.installCrud() {
        val spec = CrudRouteSpec(
            path = contract.path,
            authenticated = contract.authenticated,
            entityClass = service.entityClass,
            operations = service,
            objectMapper = platformObjectMapper(),
            enabledOperations = enabledCrudOperations,
            excelOperations = excelOperations,
        )
        installCrudOperations(spec)
        installPageMetadata { contract }
    }

    /** 在 CRUD 之后安装由模型继承提供的通用能力。 */
    fun Route.installCapabilities() = Unit
}

/** 启用元数据声明的 CRUD 路由。 */
interface CrudController<E : Any> : LowcodeEntityController<E> {
    @Suppress("UNCHECKED_CAST")
    override val service: IService<E>
        get() {
            val entityType = this::class.requireGenericTypeArguments(CrudController::class).single()
            return KoinPlatform.getKoin()
                .getGenericBean(IService::class, entityType) as IService<E>
        }

    override val enabledCrudOperations: Set<CrudRouteOperation>
        get() = contract.enabledOperations.mapTo(linkedSetOf(), CrudRouteOperation::valueOf)
}

/** 启用 Service 中由元数据配置的 Excel 导入导出路由。 */
interface ExcelController<E : Any> : LowcodeEntityController<E> {
    override val service: IExcelService<E>

    override val excelOperations: CrudExcelOperations
        get() = service
}
