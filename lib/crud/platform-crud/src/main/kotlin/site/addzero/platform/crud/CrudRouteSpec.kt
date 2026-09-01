package site.addzero.platform.crud

import tools.jackson.databind.ObjectMapper
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.content.NullBody
import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.server.request.receiveMultipart
import io.ktor.server.request.receiveText
import io.ktor.server.response.header
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.platformObjectMapper
import io.ktor.server.response.respond
import io.ktor.utils.io.readRemaining
import kotlinx.io.readByteArray
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlin.reflect.KClass

/** 可安全提供给导出等只读扩展的分页查询能力。 */
fun interface CrudPageQuery<E : Any> {
    suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E>
}

interface CrudOperations<E : Any> : IService<E>, CrudPageQuery<E> {
    suspend fun create(entity: E): E

    suspend fun upsert(entity: E): E

    suspend fun update(entity: E): Int

    suspend fun delete(id: Long): Boolean

    suspend fun deleteList(ids: List<Long>): Boolean

    suspend fun findById(id: Long): E?

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E>

    suspend fun simpleList(): List<E> = simpleList(emptyMap())

    suspend fun simpleList(conditions: Map<String, List<String>>): List<E>

    suspend fun listByCondition(condition: E?): List<E>

    override suspend fun save(entity: E): E = create(entity)

    override suspend fun saveOrUpdate(entity: E): E = upsert(entity)

    override suspend fun updateById(entity: E): Int = update(entity)

    override suspend fun removeById(id: Long): Boolean = delete(id)

    override suspend fun removeByIds(ids: Collection<Long>): Boolean = deleteList(ids.toList())

    override suspend fun getById(id: Long): E? = findById(id)

    override suspend fun list(): List<E> = simpleList()

    override suspend fun list(conditions: Map<String, List<String>>): List<E> = simpleList(conditions)

    override suspend fun list(entity: E?): List<E> = listByCondition(entity)

    suspend fun tree(keyword: String?): List<E> =
        throw UnsupportedOperationException("当前实体未启用树形查询")

    suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> =
        throw UnsupportedOperationException("当前实体未启用树形面包屑")

    suspend fun move(command: CrudTreeMoveCommand): Boolean =
        throw UnsupportedOperationException("当前实体未启用树形移动")

    suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean =
        throw UnsupportedOperationException("当前实体未启用树形父级变更")
}

data class CrudRouteSpec<E : Any>(
    val path: String,
    val entityClass: KClass<E>,
    val operations: CrudOperations<E>,
    val objectMapper: ObjectMapper,
    val enabledOperations: Set<CrudRouteOperation> = CrudRouteOperation.entries.toSet(),
    val excelOperations: CrudExcelOperations? = null,
    val authenticated: Boolean = true,
)

data class CrudQueryField(
    val propertyName: String,
    val parameterName: String,
    val operator: CrudQueryOperator,
    val endParameterName: String? = null,
    val required: Boolean = false,
    val stateCases: List<CrudQueryStateCase> = emptyList(),
)

data class CrudOrder(
    val propertyName: String,
    val direction: CrudOrderDirection = CrudOrderDirection.ASC,
)

enum class CrudOrderDirection {
    ASC,
    DESC,
}

data class CrudQueryStateCase(
    val parameterValue: String,
    val operator: CrudQueryOperator,
    val expression: String,
)

data class CrudTreeSpec(
    val parentIdProperty: String = "parentId",
    val childrenProperty: String = "children",
    val keywordProperty: String = "name",
    val sortProperty: String? = "sort",
)

/**
 * 树节点面包屑。
 */
data class CrudTreeBreadcrumb<E : Any>(
    /** 当前节点编号。 */
    val nodeId: Long,
    /** 从根节点到当前节点的路径。 */
    val nodes: List<E>,
    /** 面包屑文本。 */
    val breadcrumbText: String,
)

/**
 * 树节点拖拽移动命令。
 */
data class CrudTreeMoveCommand(
    /** 源节点编号。 */
    val sourceId: Long,
    /** 目标节点编号。 */
    val targetId: Long,
    /** 拖拽位置：before、after 或 inner。 */
    val dropType: String,
)

/**
 * 树节点父级变更命令。
 */
data class CrudTreeChangeParentCommand(
    /** 当前节点编号。 */
    val nodeId: Long,
    /** 新父节点编号，根节点传 0 或 null。 */
    val parentId: Long?,
)

enum class CrudQueryOperator {
    EQ,
    NE,
    GT,
    GE,
    LT,
    LE,
    IS_NULL,
    IS_NOT_NULL,
    LIKE,
    STARTS_WITH,
    ENDS_WITH,
    KEYWORD,
    IN,
    NOT_IN,
    BETWEEN,
    TIME_RANGE,
    STATE_SWITCH,
}

enum class CrudRouteOperation {
    CREATE,
    UPSERT,
    UPDATE,
    DELETE,
    DELETE_LIST,
    GET,
    PAGE,
    SIMPLE_LIST,
    LIST_BY_CONDITION,
    TREE,
}

fun <E : Any> Route.installCrud(spec: CrudRouteSpec<E>) {
    route(spec.path) {
        installCrudOperations(spec)
    }
}

/** 在当前 Route 下安装 CRUD、树和 Excel 能力。 */
fun <E : Any> Route.installCrudOperations(spec: CrudRouteSpec<E>) {
    if (!spec.authenticated) {
        allowAnonymous {
            registerCrudOperations(spec)
        }
        return
    }
    registerCrudOperations(spec)
}

private fun <E : Any> Route.registerCrudOperations(spec: CrudRouteSpec<E>) {
    if (CrudRouteOperation.CREATE in spec.enabledOperations) {
        post("/create") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.create(entity)
            call.respond<Any>(response)
        }
    }
    if (CrudRouteOperation.UPSERT in spec.enabledOperations) {
        post("/upsert") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.upsert(entity)
            call.respond<Any>(response)
        }
    }
    if (CrudRouteOperation.UPDATE in spec.enabledOperations) {
        put("/update") {
            val entity = call.receiveCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.update(entity)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.DELETE in spec.enabledOperations) {
        delete("/delete") {
            val id: Long by call.queryParameters
            val response = spec.operations.delete(id)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.DELETE_LIST in spec.enabledOperations) {
        delete("/delete-list") {
            val ids: List<Long> by call.queryParameters
            val response = spec.operations.deleteList(ids)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.GET in spec.enabledOperations) {
        get("/get") {
            val id: Long by call.queryParameters
            val entity = spec.operations.findById(id)
            val response = entity ?: NullBody
            call.respond(response)
        }
    }
    if (CrudRouteOperation.PAGE in spec.enabledOperations) {
        get("/page") {
            val pageNo: Int? by call.queryParameters
            val pageSize: Int? by call.queryParameters
            val conditions = call.crudQueryConditions(PAGE_QUERY_PARAMETERS)
            val resolvedPageNo = pageNo ?: 1
            val resolvedPageSize = pageSize ?: 10
            val response = spec.operations.page(resolvedPageNo, resolvedPageSize, conditions)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.SIMPLE_LIST in spec.enabledOperations) {
        SIMPLE_LIST_PATHS.forEach { path ->
            get(path) {
                val conditions = call.crudQueryConditions(PAGE_QUERY_PARAMETERS)
                val response = spec.operations.simpleList(conditions)
                call.respond(response)
            }
        }
    }
    if (CrudRouteOperation.LIST_BY_CONDITION in spec.enabledOperations) {
        post("/list-by-condition") {
            val condition = call.receiveOptionalCrudEntity(spec.entityClass, spec.objectMapper)
            val response = spec.operations.listByCondition(condition)
            call.respond(response)
        }
    }
    if (CrudRouteOperation.TREE in spec.enabledOperations) {
        get("/tree") {
            val keyword: String? by call.queryParameters
            val response = spec.operations.tree(keyword)
            call.respond(response)
        }
        get("/breadcrumb") {
            val nodeId: Long by call.queryParameters
            val response = spec.operations.breadcrumb(nodeId)
            call.respond(response)
        }
        put("/move") {
            val command = call.receiveCrudTreeMoveCommand(spec.objectMapper)
            val response = spec.operations.move(command)
            call.respond(response)
        }
        put("/change-parent") {
            val command = call.receiveCrudJson(CrudTreeChangeParentCommand::class.java, spec.objectMapper)
            val response = spec.operations.changeParent(command)
            call.respond(response)
        }
    }
    spec.excelOperations?.let { excel ->
        if (excel.spec.exportEnabled) {
            get("/export-excel") {
                val conditions = call.request.queryParameters.entries()
                    .associate { entry -> entry.key to entry.value }
                val file = excel.export(conditions)
                call.respondCrudExcel(file)
            }
        }
        if (excel.spec.importEnabled) {
            get("/get-import-template") {
                val file = excel.importTemplate()
                call.respondCrudExcel(file)
            }
            post("/import") {
                val upload = call.receiveCrudExcelUpload()
                val affectedRows = excel.import(upload.bytes, upload.updateSupport)
                call.respond(affectedRows)
            }
        }
    }
}

/** 解析后的 CRUD Excel 上传内容。 */
data class CrudExcelUpload(
    val bytes: ByteArray,
    val updateSupport: Boolean,
)

/** 读取 CRUD Excel 上传内容并限制文件大小。 */
suspend fun ApplicationCall.receiveCrudExcelUpload(): CrudExcelUpload {
    var fileBytes: ByteArray? = null
    val updateSupport: Boolean? by request.queryParameters
    var resolvedUpdateSupport = updateSupport ?: false
    val multipart = receiveMultipart()
    multipart.forEachPart { part ->
        try {
            when (part) {
                is PartData.FileItem -> {
                    if (part.name == "file") {
                        val packet = part.provider().readRemaining(MAX_EXCEL_FILE_BYTES + 1L)
                        val bytes = packet.readByteArray()
                        if (bytes.size > MAX_EXCEL_FILE_BYTES) {
                            throw ValidationException("Excel 文件不能超过 10 MB")
                        }
                        fileBytes = bytes
                    }
                }
                is PartData.FormItem -> {
                    if (part.name == "updateSupport") {
                        resolvedUpdateSupport = part.value.toOptionalBoolean("updateSupport") ?: false
                    }
                }
                else -> Unit
            }
        } finally {
            part.release()
        }
    }
    return CrudExcelUpload(
        bytes = fileBytes ?: throw ValidationException("Excel 文件不能为空"),
        updateSupport = resolvedUpdateSupport,
    )
}

/** 响应 CRUD Excel 文件。 */
suspend fun ApplicationCall.respondCrudExcel(file: CrudExcelFile) {
    val encodedFileName = URLEncoder.encode(file.fileName, StandardCharsets.UTF_8).replace("+", "%20")
    response.header(HttpHeaders.ContentDisposition, "attachment; filename*=UTF-8''$encodedFileName")
    val contentType = if (file.fileName.endsWith(".xls", ignoreCase = true)) XLS_CONTENT_TYPE else XLSX_CONTENT_TYPE
    respondBytes(file.bytes, ContentType.parse(contentType))
}

/** 按 Jimmer 实体类型读取 CRUD 请求体。 */
suspend fun <E : Any> ApplicationCall.receiveCrudEntity(
    entityClass: KClass<E>,
    objectMapper: ObjectMapper = platformObjectMapper(),
): E = receiveCrudJson(entityClass.java, objectMapper)

/** 读取可为空的 CRUD 条件实体。 */
suspend fun <E : Any> ApplicationCall.receiveOptionalCrudEntity(
    entityClass: KClass<E>,
    objectMapper: ObjectMapper = platformObjectMapper(),
): E? {
    val body = receiveText()
    if (body.isBlank()) {
        return null
    }
    return runCatching { objectMapper.readValue(body, entityClass.java) }
        .getOrElse { cause -> throw ValidationException(cause.message ?: "请求体格式错误") }
}

/** 读取并规范化树节点移动命令。 */
suspend fun ApplicationCall.receiveCrudTreeMoveCommand(
    objectMapper: ObjectMapper = platformObjectMapper(),
): CrudTreeMoveCommand {
    val command = receiveCrudJson(CrudTreeMoveCommand::class.java, objectMapper)
    if (command.dropType.isBlank()) {
        throw ValidationException("拖拽位置不能为空")
    }
    return command.copy(dropType = command.dropType.trim())
}

/** 使用平台 ObjectMapper 读取 CRUD JSON。 */
suspend fun <T : Any> ApplicationCall.receiveCrudJson(
    type: Class<T>,
    objectMapper: ObjectMapper = platformObjectMapper(),
): T {
    val body = receiveText()
    return runCatching { objectMapper.readValue(body, type) }
        .getOrElse { cause -> throw ValidationException(cause.message ?: "请求体格式错误") }
}

private fun String?.toOptionalBoolean(name: String): Boolean? {
    if (this.isNullOrBlank()) {
        return null
    }
    return when (trim().lowercase()) {
        "true" -> true
        "false" -> false
        else -> throw ValidationException("请求参数 $name 必须是 true 或 false")
    }
}

/** 提取排除分页字段后的 CRUD 查询条件。 */
fun ApplicationCall.crudQueryConditions(excludedNames: Set<String> = emptySet()): Map<String, List<String>> =
    request.queryParameters.entries()
        .filterNot { entry -> entry.key in excludedNames }
        .associate { entry -> entry.key to entry.value }

private const val MAX_EXCEL_FILE_BYTES = 10L * 1024 * 1024
private const val XLS_CONTENT_TYPE = "application/vnd.ms-excel"
private const val XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
private val PAGE_QUERY_PARAMETERS = setOf("pageNo", "pageSize")
private val SIMPLE_LIST_PATHS = listOf(
    "/simple-list",
    "/list",
    "/list-all",
    "/list-by-condition",
    "/list-simple",
    "/list-all-simple",
)
