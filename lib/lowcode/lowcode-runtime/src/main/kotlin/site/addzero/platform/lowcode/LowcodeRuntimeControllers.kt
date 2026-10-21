package site.addzero.platform.lowcode

import tools.jackson.databind.ObjectMapper
import io.ktor.http.content.NullBody
import io.ktor.server.routing.route
import io.ktor.server.routing.Route
import io.ktor.http.HttpMethod
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.method
import io.ktor.server.sse.ServerSSESession
import io.ktor.server.sse.sse
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.webSocket
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.koin.core.Koin
import org.koin.core.annotation.Single
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.service.CrudExcelDictionarySpi
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.excel.service.CrudExcelImportSpi
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.entity.model.CrudQueryField
import site.addzero.platform.crud.entity.enums.CrudQueryOperator
import site.addzero.platform.crud.entity.model.CrudQueryStateCase
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.crud.tree.model.CrudTreeSpec
import site.addzero.platform.crud.excel.service.impl.PersistentCrudExcelOperations
import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.crud.metadata.assist.buildResponseFetcher
import site.addzero.platform.crud.routing.controller.installCrud
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.lowcode.generator.LsiLowcodeContract
import site.addzero.platform.lowcode.generator.LsiLowcodeDtoSchema
import site.addzero.platform.lowcode.generator.LsiLowcodeDiscriminator
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeApiParameterLocation
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport
import site.addzero.platform.lowcode.generator.toLowcodeRestContract
import site.addzero.platform.core.ValidationException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.web.Controller
import site.addzero.platform.web.respondRaw
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.allowAnonymous
import kotlin.reflect.KClass

interface LowcodeRuntimeController {
    val routeKey: String
    val entityClass: KClass<*>?
        get() = null
    val contract: LowcodeRestContract
    val installsRuntimeRoutes: Boolean
        get() = true

    fun install(route: Route, runtime: LowcodeRouteRuntime)
}

/**
 * 安装不依赖实体模型的业务接口契约。
 */
class ConfiguredLowcodeContractController(
    private val contractConfig: LsiLowcodeContract,
) : LowcodeRuntimeController {
    override val routeKey: String = contractConfig.path
    override val contract: LowcodeRestContract = contractConfig.toLowcodeRestContract()

    override fun install(route: Route, runtime: LowcodeRouteRuntime) {
        route.installCustomOperations(contract, runtime)
    }
}

/**
 * 仅向 Studio 和 OpenAPI 暴露契约元数据，运行时路由编译生成的 Controller 安装。
 */
class ConfiguredLowcodeContractMetadataController(
    private val contractConfig: LsiLowcodeContract,
) : LowcodeRuntimeController {
    override val routeKey: String = contractConfig.path
    override val contract: LowcodeRestContract = contractConfig.toLowcodeRestContract()
    override val installsRuntimeRoutes: Boolean = false

    override fun install(route: Route, runtime: LowcodeRouteRuntime) = Unit
}

/**
 * 仅向 Studio 和 OpenAPI 暴露实体契约元数据，运行时路由由目标业务模块的 Controller 安装。
 */
class ConfiguredLowcodeRouteMetadataController(
    private val routeConfig: LsiLowcodeRoute,
) : LowcodeRuntimeController {
    override val routeKey: String = routeConfig.path
    override val contract: LowcodeRestContract = routeConfig.toLowcodeRestContract()
    override val installsRuntimeRoutes: Boolean = false

    override fun install(route: Route, runtime: LowcodeRouteRuntime) = Unit
}

/**
 * 运行时低代码路由配置源。
 */
interface LowcodeRuntimeControllerProvider {
    fun controllers(): List<LowcodeRuntimeController>
}

/**
 * 使用 Models 中的 LSI 配置提供实体契约或安装宿主动态路由。
 */
class ConfiguredLowcodeRuntimeController(
    private val routeConfig: LsiLowcodeRoute,
    override val entityClass: KClass<Any>,
) : LowcodeRuntimeController {
    override val routeKey: String = routeConfig.path
    override val contract: LowcodeRestContract = routeConfig.toLowcodeRestContract()

    override fun install(route: Route, runtime: LowcodeRouteRuntime) {
        val operations = contract.createCrudOperations(
            entityClass = entityClass,
            sqlClient = runtime.sqlClient,
            transaction = runtime.transaction,
            callContextProvider = runtime.callContextProvider,
            mutationSpi = runtime.mutationHook(entityClass, contract),
        )
        val excelOperations = contract.excel?.let { excel ->
            PersistentCrudExcelOperations(
                entityClass = entityClass,
                objectMapper = runtime.objectMapper,
                operations = operations,
                spec = excel.toCrudExcelSpec(),
                importSpi = runtime.excelImportProvider(entityClass),
                exportSpi = runtime.excelExportProvider(entityClass),
                dictionarySpi = runtime.excelDictionaryProvider,
            )
        }
        val enabledOperations = contract.enabledOperations.mapTo(linkedSetOf(), CrudRouteOperation::valueOf)
        contract.paths.forEach { path ->
            route.installCrud(
                CrudRouteSpec(
                    path = path,
                    authenticated = contract.authenticated,
                    entityClass = entityClass,
                    operations = operations,
                    objectMapper = runtime.objectMapper,
                    enabledOperations = enabledOperations,
                    excelOperations = excelOperations,
                ),
            )
        }
        contract.paths.forEach { path ->
            route.route(path) {
                installPageMetadata { contract }
            }
        }
        route.installCustomOperations(contract, runtime)
    }
}

interface LowcodeCustomOperationHandler {
    val operationKey: String

    suspend fun handleHttp(call: ApplicationCall) {
        throw UnsupportedOperationException("自定义接口 $operationKey 未实现 HTTP 处理")
    }

    suspend fun handleSse(session: ServerSSESession) {
        throw UnsupportedOperationException("自定义接口 $operationKey 未实现 SSE 处理")
    }

    suspend fun handleWebSocket(session: DefaultWebSocketServerSession) {
        throw UnsupportedOperationException("自定义接口 $operationKey 未实现 WebSocket 处理")
    }
}

/**
 * 读取自定义契约声明的单值参数。
 */
fun ApplicationCall.lowcodeParameter(location: LowcodeApiParameterLocation, name: String): String? = when (location) {
    LowcodeApiParameterLocation.PATH -> parameters[name]
    LowcodeApiParameterLocation.QUERY -> request.queryParameters[name]
    LowcodeApiParameterLocation.HEADER -> request.headers[name]
    LowcodeApiParameterLocation.COOKIE -> request.cookies[name]
}

/**
 * 读取自定义契约声明的必填单值参数。
 */
fun ApplicationCall.requiredLowcodeParameter(location: LowcodeApiParameterLocation, name: String): String =
    lowcodeParameter(location, name)?.takeIf(String::isNotBlank)
        ?: throw ValidationException("请求参数 $name 不能为空")

/**
 * 读取自定义契约声明的多值参数。
 */
fun ApplicationCall.lowcodeParameters(location: LowcodeApiParameterLocation, name: String): List<String> =
    when (location) {
        LowcodeApiParameterLocation.QUERY -> request.queryParameters.getAll(name).orEmpty()
        else -> listOfNotNull(lowcodeParameter(location, name))
    }

/**
 * 读取自定义契约声明的必填多值参数。
 */
fun ApplicationCall.requiredLowcodeParameters(location: LowcodeApiParameterLocation, name: String): List<String> =
    lowcodeParameters(location, name).takeIf { values -> values.isNotEmpty() }
        ?: throw ValidationException("请求参数 $name 不能为空")

/**
 * 按操作契约声明输出统一包装或裸响应负载。
 */
suspend fun ApplicationCall.respondOperationPayload(payload: Any?, responseEnvelope: Boolean) {
    if (responseEnvelope) {
        respond(payload ?: NullBody)
        return
    }
    respondRaw(payload ?: emptyMap<String, Any?>())
}

/**
 * 兼容尚未重新物化的旧生成源码；新生成代码使用 [respondOperationPayload]。
 */
suspend fun ApplicationCall.respondLowcodeResult(data: Any?, envelope: Boolean) {
    respondOperationPayload(data, envelope)
}

data class LowcodeRestContract(
    val modelName: String,
    val modelDescription: String? = null,
    val schemaName: String,
    val path: String,
    val aliasPaths: List<String> = emptyList(),
    val enabledOperations: Set<String>,
    val tree: LowcodeTreeContract? = null,
    val properties: List<LowcodeSchemaProperty>,
    val queryFields: List<LowcodeQueryField> = emptyList(),
    val defaultOrders: List<LowcodeOrderContract> = emptyList(),
    val fetchPaths: List<String> = emptyList(),
    val excludePaths: List<String> = emptyList(),
    val excel: LowcodeExcelContract? = null,
    val customOperations: List<LsiLowcodeCustomOperation> = emptyList(),
    val dtoSchemas: List<LsiLowcodeDtoSchema> = emptyList(),
    val discriminator: LsiLowcodeDiscriminator? = null,
    val agentExposure: site.addzero.platform.lowcode.generator.LsiAgentExposure =
        site.addzero.platform.lowcode.generator.LsiAgentExposure(),
    val authenticated: Boolean = true,
    val modelCode: String? = null,
) {
    val paths: List<String>
        get() = listOf(path) + aliasPaths
}

data class LowcodeOrderContract(
    val propertyName: String,
    val direction: LowcodeOrderDirection = LowcodeOrderDirection.ASC,
)

enum class LowcodeOrderDirection {
    ASC,
    DESC,
}

data class LowcodeTreeContract(
    val parentIdProperty: String,
    val childrenProperty: String,
    val keywordProperty: String,
    val sortProperty: String? = null,
)

data class LowcodeExcelContract(
    val importEnabled: Boolean,
    val exportEnabled: Boolean,
    val fileName: String,
    val templateFileName: String,
    val sheetName: String,
    val templateSheetName: String = sheetName,
    val importColumns: List<LowcodeSchemaProperty>,
    val exportColumns: List<LowcodeSchemaProperty>,
    val customImport: Boolean = false,
    val customExport: Boolean = false,
)

data class LowcodeSchemaProperty(
    val name: String,
    val type: String,
    val format: String? = null,
    val required: Boolean,
    val arrayItemType: String? = null,
    val description: String? = null,
    val dictionaryCode: String? = null,
    val referenceTargetModelCode: String? = null,
    val referencePropertyName: String? = null,
    val enumValues: List<String> = emptyList(),
    val maxLength: Int? = null,
    val identifier: Boolean = false,
    val createWritable: Boolean = true,
    val updateWritable: Boolean = true,
    val label: String? = null,
    val orderNo: Int = 0,
    val listVisible: Boolean = false,
    val formVisible: Boolean = false,
    val formControl: String? = null,
)

data class LowcodeQueryField(
    val propertyName: String,
    val parameterName: String,
    val operator: String,
    val type: String,
    val format: String? = null,
    val endParameterName: String? = null,
    val required: Boolean = false,
    val stateCases: List<LowcodeQueryStateCase> = emptyList(),
    val description: String? = null,
    val enumValues: List<String> = emptyList(),
    val label: String? = null,
)

data class LowcodeQueryStateCase(
    val parameterValue: String,
    val operator: String,
    val expression: String,
)

fun LowcodeExcelContract.toCrudExcelSpec(): CrudExcelSpec = CrudExcelSpec(
    importEnabled = importEnabled,
    exportEnabled = exportEnabled,
    fileName = fileName,
    templateFileName = templateFileName,
    sheetName = sheetName,
    templateSheetName = templateSheetName,
    customExport = customExport,
    customImport = customImport,
    importColumns = importColumns.toCrudExcelColumns(),
    exportColumns = exportColumns.toCrudExcelColumns(),
)

private fun List<LowcodeSchemaProperty>.toCrudExcelColumns(): List<CrudExcelColumn> =
    map { column ->
        CrudExcelColumn(
            propertyName = column.name,
            title = column.excelTitle(),
            required = column.required,
            type = column.type,
            format = column.format,
            dictionaryCode = column.dictionaryCode,
            description = column.description,
        )
    }

private fun LowcodeSchemaProperty.excelTitle(): String =
    description
        ?.lineSequence()
        ?.firstOrNull()
        ?.trim()
        ?.removeSuffix("。")
        ?.takeIf(String::isNotEmpty)
        ?: name

data class LowcodeRouteRuntime(
    val sqlClient: KSqlClient,
    val transaction: Transaction,
    val callContextProvider: CallContextProvider,
    val objectMapper: ObjectMapper,
    val mutationHooks: Map<KClass<*>, CrudMutationSpi<*>>,
    val excelImportProviders: Map<KClass<*>, CrudExcelImportSpi<*>>,
    val excelExportProviders: Map<KClass<*>, CrudExcelExportSpi<*>>,
    val excelDictionaryProvider: CrudExcelDictionarySpi?,
    val customOperationHandlers: Map<String, LowcodeCustomOperationHandler> = emptyMap(),
    val storedFunctionExecutor: StoredFunctionExecutor,
    val validator: LowcodeRuntimeValidator,
) {
    @Suppress("UNCHECKED_CAST")
    fun <E : Any> mutationHook(entityClass: KClass<E>): CrudMutationSpi<E>? =
        mutationHooks[entityClass] as? CrudMutationSpi<E>

    fun <E : Any> mutationHook(entityClass: KClass<E>, modelCode: String?): CrudMutationSpi<E>? {
        val delegate = mutationHook(entityClass)
        return modelCode?.let { code ->
            MetadataValidatedCrudMutationImpl(entityClass, delegate) { phase, entity ->
                validator.validateModel(code, phase, entity)
            }
        } ?: delegate
    }

    fun <E : Any> mutationHook(entityClass: KClass<E>, contract: LowcodeRestContract): CrudMutationSpi<E> =
        MetadataValidatedCrudMutationImpl(entityClass, mutationHook(entityClass)) { phase, entity ->
            validator.validateModel(contract, phase, entity)
        }

    @Suppress("UNCHECKED_CAST")
    fun <E : Any> excelImportProvider(entityClass: KClass<E>): CrudExcelImportSpi<E>? =
        excelImportProviders[entityClass] as? CrudExcelImportSpi<E>

    @Suppress("UNCHECKED_CAST")
    fun <E : Any> excelExportProvider(entityClass: KClass<E>): CrudExcelExportSpi<E>? =
        excelExportProviders[entityClass] as? CrudExcelExportSpi<E>
}

/**
 * 统一组装生成 Controller 与动态低代码路由共用的运行时依赖。
 */
@Single
class LowcodeRouteRuntimeProvider(
    sqlClient: KSqlClient,
    transaction: Transaction,
    callContextProvider: CallContextProvider,
    mutationHooks: List<CrudMutationSpi<*>>,
    excelImportProviders: List<CrudExcelImportSpi<*>>,
    excelExportProviders: List<CrudExcelExportSpi<*>>,
    excelDictionaryProviders: List<CrudExcelDictionarySpi>,
    customOperationHandlers: List<LowcodeCustomOperationHandler>,
    storedFunctionExecutor: StoredFunctionExecutor,
    validator: LowcodeRuntimeValidator,
) {
    val runtime: LowcodeRouteRuntime

    init {
        mutationHooks.requireUniqueEntity("低代码写操作 Hook", CrudMutationSpi<*>::entityClass)
        excelImportProviders.requireUniqueEntity(
            "低代码 Excel 导入提供器",
            CrudExcelImportSpi<*>::entityClass,
        )
        excelExportProviders.requireUniqueEntity(
            "低代码 Excel 导出提供器",
            CrudExcelExportSpi<*>::entityClass,
        )
        require(excelDictionaryProviders.size <= 1) {
            "低代码 Excel 字典提供器重复: ${excelDictionaryProviders.mapNotNull { provider -> provider::class.qualifiedName }.sorted()}"
        }
        val duplicateOperationKeys = customOperationHandlers
            .groupingBy(LowcodeCustomOperationHandler::operationKey)
            .eachCount()
            .filterValues { count -> count > 1 }
            .keys
        require(duplicateOperationKeys.isEmpty()) {
            "低代码自定义接口实现重复: ${duplicateOperationKeys.sorted().joinToString()}"
        }
        runtime = LowcodeRouteRuntime(
            sqlClient = sqlClient,
            transaction = transaction,
            callContextProvider = callContextProvider,
            objectMapper = platformObjectMapper(),
            mutationHooks = mutationHooks.associateBy(CrudMutationSpi<*>::entityClass),
            excelImportProviders = excelImportProviders.associateBy(CrudExcelImportSpi<*>::entityClass),
            excelExportProviders = excelExportProviders.associateBy(CrudExcelExportSpi<*>::entityClass),
            excelDictionaryProvider = excelDictionaryProviders.singleOrNull(),
            customOperationHandlers = customOperationHandlers.associateBy(LowcodeCustomOperationHandler::operationKey),
            storedFunctionExecutor = storedFunctionExecutor,
            validator = validator,
        )
    }
}

private fun <T> List<T>.requireUniqueEntity(
    label: String,
    entityClass: (T) -> KClass<*>,
) {
    val duplicateEntities = groupingBy(entityClass)
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
    require(duplicateEntities.isEmpty()) {
        "$label 重复: ${duplicateEntities.mapNotNull(KClass<*>::qualifiedName).sorted().joinToString()}"
    }
}

fun <E : Any> LowcodeRestContract.createCrudOperations(
    entityClass: KClass<E>,
    sqlClient: KSqlClient,
    transaction: Transaction,
    callContextProvider: CallContextProvider,
    mutationSpi: CrudMutationSpi<E>? = null,
): PersistentCrudOperations<E> = PersistentCrudOperations(
    entityClass = entityClass,
    sqlClient = sqlClient,
    transaction = transaction,
    callContextProvider = callContextProvider,
    queryFields = queryFields.map { field ->
        CrudQueryField(
            propertyName = field.propertyName,
            parameterName = field.parameterName,
            operator = CrudQueryOperator.valueOf(field.operator),
            endParameterName = field.endParameterName,
            required = field.required,
            stateCases = field.stateCases.map { stateCase ->
                CrudQueryStateCase(
                    parameterValue = stateCase.parameterValue,
                    operator = CrudQueryOperator.valueOf(stateCase.operator),
                    expression = stateCase.expression,
                )
            },
        )
    },
    defaultOrders = defaultOrders.map { order ->
        site.addzero.platform.crud.entity.model.CrudOrder(
            propertyName = order.propertyName,
            direction = site.addzero.platform.crud.entity.enums.CrudOrderDirection.valueOf(order.direction.name),
        )
    },
    fetchPaths = fetchPaths,
    excludePaths = excludePaths,
    treeSpec = tree?.let { value ->
        CrudTreeSpec(
            parentIdProperty = value.parentIdProperty,
            childrenProperty = value.childrenProperty,
            keywordProperty = value.keywordProperty,
            sortProperty = value.sortProperty,
        )
    },
    mutationSpi = mutationSpi,
)

fun <E : Any> LowcodeRestContract.createResponseFetcher(entityClass: KClass<E>): Fetcher<E> =
    buildResponseFetcher(entityClass, fetchPaths, excludePaths)

fun Route.installLowcodeControllers(koin: Koin): Boolean {
    val controllers = koin.resolveLowcodeRuntimeControllers()
    val dynamicOperationResolvers = koin.getAll<DynamicOperationResolver>()
    val dynamicHttpOperationResolvers = koin.getAll<DynamicHttpOperationResolver>()
    val runtimeControllers = selectLowcodeRuntimeControllers(
        controllers = controllers,
        compiledContracts = koin.resolveCompiledLowcodeContracts(),
    )
    if (runtimeControllers.isEmpty() &&
        dynamicOperationResolvers.isEmpty() &&
        dynamicHttpOperationResolvers.isEmpty()
    ) {
        return false
    }
    runtimeControllers.map(LowcodeRuntimeController::contract)
        .requireUniqueRouteSignatures("低代码运行时路由")
    val runtime = koin.get<LowcodeRouteRuntimeProvider>().runtime
    runtimeControllers.sortedBy { controller -> controller.routeKey }
        .forEach { controller -> controller.install(this, runtime) }
    installDynamicOperations(
        resolvers = dynamicOperationResolvers,
        executor = runtime.storedFunctionExecutor,
        objectMapper = runtime.objectMapper,
        httpResolvers = dynamicHttpOperationResolvers,
    )
    return true
}

internal fun selectLowcodeRuntimeControllers(
    controllers: List<LowcodeRuntimeController>,
    compiledContracts: List<LowcodeRestContract>,
): List<LowcodeRuntimeController> {
    val compiledContractKeys = compiledContracts.mapTo(hashSetOf(), LowcodeRestContract::contractKey)
    return controllers.filter { controller ->
        controller.installsRuntimeRoutes && controller.contract.contractKey() !in compiledContractKeys
    }
}

fun Route.installCustomOperations(
    contract: LowcodeRestContract,
    runtime: LowcodeRouteRuntime,
) = installCustomOperations(
    contract,
    contract.customOperations
        .filter { operation -> operation.storedFunctionCode != null }
        .associate { operation ->
            val handler = StoredFunctionOperationHandler(
                operation = operation,
                ownerSchemaName = contract.schemaName,
                executor = runtime.storedFunctionExecutor,
                objectMapper = runtime.objectMapper,
            )
            handler.operationKey to handler
        } + runtime.customOperationHandlers,
)

/**
 * 安装已编译契约中由 Studio 函数实现的 HTTP 操作。
 *
 * 独立契约编译后不再经过动态 Controller，因此由生成的 Controller 调用此扩展。
 */
fun Route.installStoredFunctionOperations(
    contract: LowcodeRestContract,
    executor: StoredFunctionExecutor,
    objectMapper: ObjectMapper = platformObjectMapper(),
) {
    contract.customOperations
        .filter { operation -> operation.isGenerated && operation.storedFunctionCode != null }
        .sortedBy(LsiLowcodeCustomOperation::operationCode)
        .forEach { operation ->
            val handler = StoredFunctionOperationHandler(
                operation = operation,
                ownerSchemaName = contract.schemaName,
                executor = executor,
                objectMapper = objectMapper,
            )
            if (!operation.authenticated) {
                allowAnonymous {
                    installCustomOperation(operation, handler)
                }
            } else {
                installCustomOperation(operation, handler)
            }
        }
}

internal fun Route.installCustomOperations(
    contract: LowcodeRestContract,
    handlers: Map<String, LowcodeCustomOperationHandler>,
) {
    contract.customOperations.filter(LsiLowcodeCustomOperation::isGenerated)
        .sortedBy(LsiLowcodeCustomOperation::operationCode)
        .forEach { operation ->
            val operationKey = operation.operationKey(contract.schemaName)
            val handler = requireNotNull(handlers[operationKey]) {
                "低代码自定义接口缺少后端实现: $operationKey"
            }
            if (!operation.authenticated) {
                allowAnonymous {
                    installCustomOperation(operation, handler)
                }
            } else {
                installCustomOperation(operation, handler)
            }
        }
}

private fun Route.installCustomOperation(
    operation: LsiLowcodeCustomOperation,
    handler: LowcodeCustomOperationHandler,
) {
    when (operation.transport) {
        LowcodeOperationTransport.HTTP -> route(operation.path) {
            method(operation.method.toKtorMethod()) {
                handle {
                    handler.handleHttp(call)
                }
            }
        }
        LowcodeOperationTransport.SSE -> sse(operation.path) {
            handler.handleSse(this)
        }
        LowcodeOperationTransport.WEBSOCKET -> webSocket(operation.path) {
            handler.handleWebSocket(this)
        }
        LowcodeOperationTransport.INTERNAL -> error("INTERNAL 操作不能安装为运行时路由: ${operation.operationCode}")
    }
}

fun LsiLowcodeCustomOperation.operationKey(ownerSchemaName: String): String =
    "$ownerSchemaName#$operationCode"

private fun LsiLowcodeCustomOperation.routeSignature(): String {
    val effectiveMethod = if (transport == LowcodeOperationTransport.HTTP) method.name else LowcodeHttpMethod.GET.name
    return "$transport:$effectiveMethod:$path"
}

private fun LowcodeHttpMethod.toKtorMethod(): HttpMethod = when (this) {
    LowcodeHttpMethod.GET -> HttpMethod.Get
    LowcodeHttpMethod.POST -> HttpMethod.Post
    LowcodeHttpMethod.PUT -> HttpMethod.Put
    LowcodeHttpMethod.PATCH -> HttpMethod.Patch
    LowcodeHttpMethod.DELETE -> HttpMethod.Delete
}

fun Koin.resolveLowcodeRuntimeControllers(): List<LowcodeRuntimeController> =
    mergeLowcodeRuntimeControllers(
        direct = getAll(),
        providers = getAll(),
    )

/** 合并编译期 Controller 契约与 Studio 动态契约。 */
fun Koin.resolveLowcodeContracts(): List<LowcodeRestContract> {
    val compiled = resolveCompiledLowcodeContracts()
    val dynamic = resolveLowcodeRuntimeControllers()
        .map(LowcodeRuntimeController::contract)
    return mergeLowcodeContracts(compiled, dynamic)
}

/** 展开编译期 Controller 可同时拥有的全部低代码契约。 */
internal fun Koin.resolveCompiledLowcodeContracts(): List<LowcodeRestContract> =
    resolveLowcodeContractProviders().flatMap(LowcodeContractProvider::contracts)

/** 合并直接契约提供者与 Controller 暴露的低代码契约。 */
fun Koin.resolveLowcodeContractProviders(): List<LowcodeContractProvider> =
    mergeLowcodeContractProviders(
        direct = getAll(),
        controllers = getAll<Controller>().filterIsInstance<LowcodeContractProvider>(),
    )

internal fun mergeLowcodeContractProviders(
    direct: List<LowcodeContractProvider>,
    controllers: List<LowcodeContractProvider>,
): List<LowcodeContractProvider> =
    (direct + controllers).distinctBy { provider -> provider::class }

internal fun mergeLowcodeContracts(
    compiled: List<LowcodeRestContract>,
    dynamic: List<LowcodeRestContract>,
): List<LowcodeRestContract> {
    val distinctCompiled = compiled.distinctBy(LowcodeRestContract::contractKey)
    val distinctDynamic = dynamic.distinctBy(LowcodeRestContract::contractKey)
    val compiledByKey = distinctCompiled.associateBy(LowcodeRestContract::contractKey)
    val dynamicKeys = distinctDynamic.mapTo(hashSetOf(), LowcodeRestContract::contractKey)
    val mergedDynamic = distinctDynamic.map { contract ->
        val fallback = compiledByKey[contract.contractKey()] ?: return@map contract
        contract.withStructuralFallback(fallback)
    }
    return (mergedDynamic + distinctCompiled.filterNot { contract -> contract.contractKey() in dynamicKeys })
        .requireUniqueRouteSignatures("低代码 Controller")
        .sortedWith(compareBy(LowcodeRestContract::path, LowcodeRestContract::schemaName))
}

private fun List<LowcodeRestContract>.requireUniqueRouteSignatures(label: String): List<LowcodeRestContract> {
    val duplicates = flatMap(LowcodeRestContract::routeSignatures)
        .groupingBy { signature -> signature }
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
    require(duplicates.isEmpty()) {
        "$label 接口重复: ${duplicates.sorted().joinToString()}"
    }
    return this
}

private fun LowcodeRestContract.contractKey(): String = schemaName

private fun LowcodeRestContract.routeSignatures(): Set<String> = buildSet {
    paths.forEach { basePath ->
        enabledOperations.forEach { operation ->
            CRUD_ROUTE_SIGNATURES[operation].orEmpty().forEach { (method, relativePath) ->
                add("HTTP:$method:${basePath.appendRoutePath(relativePath)}")
            }
        }
        excel?.let { contract ->
            if (contract.exportEnabled) {
                add("HTTP:GET:${basePath.appendRoutePath("/export-excel")}")
            }
            if (contract.importEnabled) {
                add("HTTP:GET:${basePath.appendRoutePath("/get-import-template")}")
                add("HTTP:POST:${basePath.appendRoutePath("/import")}")
            }
        }
    }
    customOperations.forEach { operation -> add(operation.routeSignature()) }
}

private fun String.appendRoutePath(relativePath: String): String =
    trimEnd('/') + "/" + relativePath.trimStart('/')

private val CRUD_ROUTE_SIGNATURES = mapOf(
    "CREATE" to listOf("POST" to "/create"),
    "UPSERT" to listOf("POST" to "/upsert"),
    "UPDATE" to listOf("PUT" to "/update"),
    "DELETE" to listOf("DELETE" to "/delete"),
    "DELETE_LIST" to listOf("DELETE" to "/delete-list"),
    "GET" to listOf("GET" to "/get"),
    "PAGE" to listOf("GET" to "/page"),
    "SIMPLE_LIST" to listOf(
        "GET" to "/simple-list",
        "GET" to "/list",
        "GET" to "/list-all",
        "GET" to "/list-by-condition",
        "GET" to "/list-simple",
        "GET" to "/list-all-simple",
    ),
    "LIST_BY_CONDITION" to listOf("POST" to "/list-by-condition"),
    "TREE" to listOf(
        "GET" to "/tree",
        "GET" to "/breadcrumb",
        "PUT" to "/move",
        "PUT" to "/change-parent",
    ),
)

internal fun mergeLowcodeRuntimeControllers(
    direct: List<LowcodeRuntimeController>,
    providers: List<LowcodeRuntimeControllerProvider>,
): List<LowcodeRuntimeController> {
    val persisted = providers.flatMap(LowcodeRuntimeControllerProvider::controllers)
        .groupBy { controller -> controller.contract.contractKey() }
        .values
        .map { candidates -> candidates.maxBy { controller -> controller.contract.properties.size } }
    val generatedByContract = direct.associateBy { controller -> controller.contract.contractKey() }
    val enrichedPersisted = persisted.map { controller ->
        val generated = generatedByContract[controller.contract.contractKey()] ?: return@map controller
        controller.withStructuralFallback(generated)
    }
    return (enrichedPersisted + direct)
        .distinctBy { controller -> controller.contract.contractKey() }
}

private fun LowcodeRuntimeController.withStructuralFallback(
    fallback: LowcodeRuntimeController,
): LowcodeRuntimeController {
    val fallbackByName = fallback.contract.properties.associateBy(LowcodeSchemaProperty::name)
    val mergedProperties = contract.properties.map { property ->
        val fallbackProperty = fallbackByName[property.name]
        property.copy(
            referenceTargetModelCode = property.referenceTargetModelCode
                ?: fallbackProperty?.referenceTargetModelCode,
            referencePropertyName = property.referencePropertyName
                ?: fallbackProperty?.referencePropertyName,
        )
    } + fallback.contract.properties.filter { property ->
        contract.properties.none { current -> current.name == property.name }
    }
    if (mergedProperties == contract.properties && installsRuntimeRoutes == fallback.installsRuntimeRoutes) {
        return this
    }
    val delegate = this
    return object : LowcodeRuntimeController {
        override val routeKey: String = delegate.routeKey
        override val entityClass: KClass<*>? = delegate.entityClass
        override val contract: LowcodeRestContract = delegate.contract.copy(properties = mergedProperties)
        override val installsRuntimeRoutes: Boolean = fallback.installsRuntimeRoutes

        override fun install(route: Route, runtime: LowcodeRouteRuntime) {
            if (installsRuntimeRoutes) {
                delegate.install(route, runtime)
            }
        }
    }
}

private fun LowcodeRestContract.withStructuralFallback(fallback: LowcodeRestContract): LowcodeRestContract {
    val fallbackByName = fallback.properties.associateBy(LowcodeSchemaProperty::name)
    val mergedProperties = properties.map { property ->
        val fallbackProperty = fallbackByName[property.name]
        property.copy(
            referenceTargetModelCode = property.referenceTargetModelCode
                ?: fallbackProperty?.referenceTargetModelCode,
            referencePropertyName = property.referencePropertyName
                ?: fallbackProperty?.referencePropertyName,
        )
    } + fallback.properties.filter { property ->
        properties.none { current -> current.name == property.name }
    }
    return copy(properties = mergedProperties)
}
