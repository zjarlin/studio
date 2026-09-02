package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import io.ktor.http.content.NullBody
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receiveText
import io.ktor.server.response.respond
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.ConfiguredLowcodeRouteMetadataController
import site.addzero.platform.lowcode.DynamicHttpOperation
import site.addzero.platform.lowcode.DynamicHttpOperationResolver
import site.addzero.platform.lowcode.LowcodeRuntimeController
import site.addzero.platform.lowcode.LowcodeRuntimeControllerProvider
import site.addzero.platform.lowcode.generator.LowcodeEntitySourceMode
import site.addzero.platform.lowcode.generator.LowcodeEnumStorage
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeRelationKind
import site.addzero.platform.lowcode.generator.entityQualifiedName
import site.addzero.platform.lowcode.generator.resolvedInheritedProperties
import site.addzero.platform.web.platformObjectMapper
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA
import tools.jackson.databind.node.ObjectNode

@Single
internal class DatabaseDynamicCrudResolver(
    private val dataSource: HikariDataSource,
    callContextProvider: CallContextProvider,
) : DynamicHttpOperationResolver, LowcodeRuntimeControllerProvider {
    private val objectMapper = platformObjectMapper()
    private val store = DynamicRecordStore(dataSource, callContextProvider, objectMapper)

    override fun controllers(): List<LowcodeRuntimeController> = dynamicCrudMetadataControllers(models())

    override fun resolve(method: LowcodeHttpMethod, path: String): DynamicHttpOperation? {
        val matches = models().mapNotNull { model -> model.matchDynamicCrud(method, path) }
        require(matches.size <= 1) { "动态 CRUD 操作重复: $method $path" }
        val match = matches.singleOrNull() ?: return null
        return DynamicHttpOperation { call -> handle(call, match) }
    }

    private suspend fun handle(call: ApplicationCall, match: DynamicCrudMatch) {
        val model = match.model
        val response: Any? = when (match.operation) {
            DynamicCrudOperation.CREATE -> store.create(model, call.receiveObject())
            DynamicCrudOperation.UPSERT -> store.upsert(model, call.receiveObject())
            DynamicCrudOperation.UPDATE -> store.update(model, call.receiveObject())
            DynamicCrudOperation.DELETE -> store.delete(model, call.requiredId())
            DynamicCrudOperation.DELETE_LIST -> store.delete(model, call.requiredIds())
            DynamicCrudOperation.GET -> store.find(model, call.requiredId()) ?: NullBody
            DynamicCrudOperation.PAGE -> store.page(
                model = model,
                pageNo = call.intParameter("pageNo", 1),
                pageSize = call.intParameter("pageSize", 10),
                parameters = call.parametersMap(),
            )
            DynamicCrudOperation.SIMPLE_LIST -> store.list(model, call.parametersMap())
            DynamicCrudOperation.LIST_BY_CONDITION -> store.listByCondition(model, call.receiveObject())
        }
        val responseBody = response ?: NullBody
        call.respond(responseBody)
    }

    private fun models(): List<LowcodeModelMeta> {
        if (!hasModelTable()) return emptyList()
        return dataSource.connection.use { connection ->
            connection.schema = DEFAULT_STUDIO_SCHEMA
            LowcodeMetadataDatabaseReader.read(connection).models.filter { model ->
                model.kind == LowcodeModelKind.ENTITY &&
                    model.entityConfig.sourceMode == LowcodeEntitySourceMode.GENERATED &&
                    model.routeConfig?.authenticated == true &&
                    !model.isCompiled()
            }
        }
    }

    private fun hasModelTable(): Boolean {
        return dataSource.connection.use { connection ->
            connection.prepareStatement("SELECT to_regclass(?) IS NOT NULL").use { statement ->
                statement.setString(1, "$DEFAULT_STUDIO_SCHEMA.lowcode_model")
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }
    }

    private fun LowcodeModelMeta.isCompiled(): Boolean {
        val qualifiedName = entityQualifiedName()
        val loaders = listOfNotNull(Thread.currentThread().contextClassLoader, javaClass.classLoader).distinct()
        return loaders.any { loader -> runCatching { Class.forName(qualifiedName, false, loader) }.isSuccess }
    }

    private fun ApplicationCall.parametersMap(): Map<String, List<String>> =
        request.queryParameters.entries().associate { (name, values) -> name to values }

    private fun ApplicationCall.requiredId(): Long {
        val id: Long by request.queryParameters
        return id
    }

    private fun ApplicationCall.requiredIds(): List<Long> {
        val ids = request.queryParameters.getAll("ids").orEmpty()
            .flatMap { value -> value.split(',') }
            .map(String::trim)
            .filter(String::isNotEmpty)
            .map { value -> value.toLongOrNull() ?: throw ValidationException("请求参数 ids 必须是整数列表") }
        if (ids.isEmpty()) throw ValidationException("请求参数 ids 不能为空")
        return ids.distinct()
    }

    private fun ApplicationCall.intParameter(name: String, default: Int): Int =
        request.queryParameters[name]?.let { value ->
            value.toIntOrNull() ?: throw ValidationException("请求参数 $name 必须是整数")
        } ?: default

    private suspend fun ApplicationCall.receiveObject(): ObjectNode {
        val text = receiveText().trim().ifEmpty { "{}" }
        val node = objectMapper.readTree(text)
        return node as? ObjectNode ?: throw ValidationException("请求体必须是 JSON 对象")
    }
}

internal fun dynamicCrudMetadataControllers(models: List<LowcodeModelMeta>): List<LowcodeRuntimeController> =
    models.mapNotNull { model ->
        model.routeConfig?.let(::ConfiguredLowcodeRouteMetadataController)
    }

internal data class DynamicCrudMatch(
    val model: DynamicCrudModel,
    val operation: DynamicCrudOperation,
)

internal data class DynamicCrudModel(
    val modelCode: String,
    val tableName: String,
    val columns: List<DynamicColumn>,
    val idColumn: DynamicColumn,
    val queryFields: List<DynamicQueryField>,
    val orders: List<DynamicOrder>,
) {
    val columnsByProperty = columns.associateBy(DynamicColumn::propertyName)
    val tenantColumn = columnsByProperty["tenantId"]
    val deletedColumn = columnsByProperty["deleted"]
    val deletedTimeColumn = columnsByProperty["deletedTime"]
    val versionColumn = columnsByProperty["version"]
}

internal data class DynamicColumn(
    val propertyName: String,
    val dbColumn: String,
    val kotlinType: String,
    val required: Boolean,
    val createWritable: Boolean,
    val updateWritable: Boolean,
    val defaultValue: String? = null,
    val serialized: Boolean = false,
    val responseVisible: Boolean = true,
)

internal data class DynamicQueryField(
    val propertyName: String,
    val parameterName: String,
    val operator: String,
    val endParameterName: String?,
    val required: Boolean,
    val stateCases: List<DynamicStateCase> = emptyList(),
)

internal data class DynamicStateCase(val parameterValue: String, val operator: String, val expression: String)

internal data class DynamicOrder(val propertyName: String, val ascending: Boolean)

internal enum class DynamicCrudOperation(val method: LowcodeHttpMethod, val paths: Set<String>) {
    CREATE(LowcodeHttpMethod.POST, setOf("create")),
    UPSERT(LowcodeHttpMethod.POST, setOf("upsert")),
    UPDATE(LowcodeHttpMethod.PUT, setOf("update")),
    DELETE(LowcodeHttpMethod.DELETE, setOf("delete")),
    DELETE_LIST(LowcodeHttpMethod.DELETE, setOf("delete-list")),
    GET(LowcodeHttpMethod.GET, setOf("get")),
    PAGE(LowcodeHttpMethod.GET, setOf("page")),
    SIMPLE_LIST(
        LowcodeHttpMethod.GET,
        setOf("simple-list", "list", "list-all", "list-by-condition", "list-simple", "list-all-simple"),
    ),
    LIST_BY_CONDITION(LowcodeHttpMethod.POST, setOf("list-by-condition")),
}

internal fun LowcodeModelMeta.matchDynamicCrud(method: LowcodeHttpMethod, path: String): DynamicCrudMatch? {
    val route = routeConfig ?: return null
    val operation = DynamicCrudOperation.entries.firstOrNull { candidate ->
        candidate.method == method && candidate.name in route.enabledOperations && route.paths(candidate).contains(path)
    } ?: return null
    val model = toDynamicCrudModel()
    return DynamicCrudMatch(model, operation)
}

private fun site.addzero.platform.lowcode.generator.LsiLowcodeRoute.paths(
    operation: DynamicCrudOperation,
): Set<String> = (listOf(path) + aliasPaths).flatMapTo(linkedSetOf()) { base ->
    operation.paths.map { suffix -> "${base.trimEnd('/')}/$suffix" }
}

internal fun LowcodeModelMeta.toDynamicCrudModel(): DynamicCrudModel {
    if (entityConfig.inheritanceRoot != null || entityConfig.inheritanceSubtype != null) {
        throw ValidationException("模型 $modelCode 使用表继承，发布编译后才能提供 CRUD")
    }
    val inherited = entityConfig.resolvedInheritedProperties().map { property ->
        DynamicColumn(
            propertyName = property.name,
            dbColumn = property.dbColumn,
            kotlinType = property.storageKotlinType ?: property.kotlinType,
            required = property.required,
            createWritable = property.createWritable,
            updateWritable = property.updateWritable,
            defaultValue = property.defaultValue,
            responseVisible = property.storageKotlinType == null,
        )
    }
    val fields = fields.map { field ->
        DynamicColumn(
            propertyName = field.fieldCode,
            dbColumn = field.dbColumn,
            kotlinType = when (field.enumStorage) {
                LowcodeEnumStorage.NAME -> "String"
                LowcodeEnumStorage.ORDINAL -> "Int"
                null -> field.kotlinType
            },
            required = field.required,
            createWritable = field.createWritable,
            updateWritable = field.updateWritable,
            defaultValue = field.defaultValue,
            serialized = field.serialized,
        )
    }
    val references = relations.filter { relation ->
        relation.relationKind == LowcodeRelationKind.MANY_TO_ONE || relation.relationKind == LowcodeRelationKind.ONE_TO_ONE
    }.map { relation ->
        DynamicColumn(
            propertyName = "${relation.relationCode}Id",
            dbColumn = requireNotNull(relation.joinColumn) { "关联 ${relation.relationCode} 缺少 joinColumn" },
            kotlinType = "Long",
            required = relation.required,
            createWritable = relation.createWritable,
            updateWritable = relation.updateWritable,
        )
    }
    val columns = (inherited + fields + references).distinctBy(DynamicColumn::dbColumn)
    val id = columns.singleOrNull { column -> column.propertyName == "id" && column.kotlinType.endsWith("Long") }
        ?: throw ValidationException("模型 $modelCode 的动态 CRUD 需要 Long 类型 id")
    return DynamicCrudModel(
        modelCode = modelCode,
        tableName = tableName,
        columns = columns,
        idColumn = id,
        queryFields = routeConfig.orEmptyQueryFields(),
        orders = routeConfig.orEmptyOrders(),
    )
}

private fun site.addzero.platform.lowcode.generator.LsiLowcodeRoute?.orEmptyQueryFields(): List<DynamicQueryField> =
    this?.queryFields.orEmpty().map { field ->
        DynamicQueryField(
            propertyName = field.propertyName,
            parameterName = field.parameterName,
            operator = field.operator,
            endParameterName = field.endParameterName,
            required = field.required,
            stateCases = field.stateCases.map { stateCase ->
                DynamicStateCase(stateCase.parameterValue, stateCase.operator, stateCase.expression)
            },
        )
    }

private fun site.addzero.platform.lowcode.generator.LsiLowcodeRoute?.orEmptyOrders(): List<DynamicOrder> =
    this?.defaultOrders.orEmpty().map { order -> DynamicOrder(order.propertyName, order.direction.name == "ASC") }
