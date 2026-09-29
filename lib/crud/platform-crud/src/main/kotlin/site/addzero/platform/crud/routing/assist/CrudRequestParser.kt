package site.addzero.platform.crud.routing.assist

import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receiveText
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.ObjectMapper
import kotlin.reflect.KClass

/** 按实体类型读取 CRUD 请求体。 */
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

/** 使用平台 ObjectMapper 读取 CRUD JSON。 */
suspend fun <T : Any> ApplicationCall.receiveCrudJson(
    type: Class<T>,
    objectMapper: ObjectMapper = platformObjectMapper(),
): T {
    val body = receiveText()
    return runCatching { objectMapper.readValue(body, type) }
        .getOrElse { cause -> throw ValidationException(cause.message ?: "请求体格式错误") }
}

/** 提取排除分页字段后的 CRUD 查询条件。 */
fun ApplicationCall.crudQueryConditions(excludedNames: Set<String> = emptySet()): Map<String, List<String>> =
    request.queryParameters.entries()
        .filterNot { entry -> entry.key in excludedNames }
        .associate { entry -> entry.key to entry.value }
