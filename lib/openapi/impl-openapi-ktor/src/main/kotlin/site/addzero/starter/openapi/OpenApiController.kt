@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.starter.openapi

import com.fasterxml.jackson.annotation.JsonIgnore
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode
import io.ktor.http.ContentType
import io.ktor.openapi.OpenApiDoc
import io.ktor.openapi.OpenApiInfo
import io.ktor.openapi.Server
import io.ktor.openapi.reflect.ReflectionJsonSchemaInference
import io.ktor.openapi.reflect.SchemaReflectionAdapter
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.plugins.origin
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.openapi.OpenApiDocSource
import io.ktor.server.routing.openapi.hide
import site.addzero.openapi.compiler.OpenApiCompiler
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.web.RestPermission
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.apiRouteAuthentication
import site.addzero.starter.web.ApiRoutePrefix
import kotlin.reflect.KClass
import kotlin.reflect.KProperty1
import kotlin.reflect.full.findAnnotation

private val openApiJsonMapper = JsonMapper.builder().build()

fun Route.installOpenApiController(
    lowcodeContracts: List<LowcodeRestContract> = emptyList(),
    lowcodeContractProvider: () -> List<LowcodeRestContract> = { lowcodeContracts },
    apiPrefix: ApiRoutePrefix = ApiRoutePrefix.ROOT,
) {
    installOpenApiRoute(lowcodeContractProvider, apiPrefix)
}

/**
 * 在给定路由下安装 OpenAPI 文档端点。
 * 后台管理需要携带登录态在同源路径读取文档，因此调用方可把端点挂在 Studio 协议边界内。
 */
fun Route.installOpenApiRoute(
    lowcodeContractProvider: () -> List<LowcodeRestContract>,
    apiPrefix: ApiRoutePrefix = ApiRoutePrefix.ROOT,
) {
    val source = OpenApiDocSource.Routing(
        contentType = ContentType.Application.Json,
        schemaInference = ReflectionJsonSchemaInference(JacksonSchemaReflectionAdapter),
    )
    allowAnonymous {
        get("/v3/api-docs") {
            val baseDocument = OpenApiDoc(
                info = OpenApiInfo(
                    title = "Application REST API",
                    version = "0.1.0",
                    description = "业务错误保持现有协议：HTTP 200，错误码写入 CommonResult.code。",
                ),
                servers = listOf(Server(call.serverUrl())),
            )
            val generatedDocument = requireNotNull(source.read(call.application, baseDocument)) {
                "无法从 Ktor 路由树生成 OpenAPI 文档"
            }
            val routeDocument = openApiJsonMapper.readTree(generatedDocument.content)
            val compilerInput = lowcodeContractProvider()
                .map { contract -> contract.toLsiOpenApiContract(apiPrefix) }
            val routeAuthentication = call.application.apiRouteAuthentication(apiPrefix.value)
            val document = OpenApiCompiler.compile(routeDocument, compilerInput)
                .withRestPermissions(apiPrefix, routeAuthentication)
            val response = openApiJsonMapper.writeValueAsString(document)
            call.respondText(response, ContentType.Application.Json)
        }.hide()
    }
}

private fun JsonNode.withRestPermissions(
    apiPrefix: ApiRoutePrefix,
    routeAuthentication: Map<String, Boolean>,
): JsonNode {
    val document = deepCopy() as ObjectNode
    val paths = document["paths"] as? ObjectNode ?: return document
    paths.properties().forEach { (path, pathNode) ->
        val operations = pathNode as? ObjectNode ?: return@forEach
        operations.properties().forEach { (method, operationNode) ->
            if (method !in HTTP_METHODS) {
                return@forEach
            }
            val operation = operationNode as? ObjectNode ?: return@forEach
            val permission = RestPermission.of(method, path, apiPrefix.value).value
            val security = operation["security"]
            val declaredAuthentication = security?.isArray == true && security.isEmpty.not()
            val authenticated = routeAuthentication[permission] ?: declaredAuthentication
            if (authenticated) {
                operation.putArray("security").addObject().putArray(JWT_SECURITY_SCHEME)
                operation.put("x-permission", permission)
            } else {
                operation.remove("security")
                operation.remove("x-permission")
            }
        }
    }
    if (routeAuthentication.values.any { authenticated -> authenticated }) {
        document.installJwtSecurityScheme()
    }
    return document
}

private fun ObjectNode.installJwtSecurityScheme() {
    val components = (get("components") as? ObjectNode) ?: putObject("components")
    val securitySchemes = (components["securitySchemes"] as? ObjectNode)
        ?: components.putObject("securitySchemes")
    if (securitySchemes.has(JWT_SECURITY_SCHEME)) {
        return
    }
    securitySchemes.putObject(JWT_SECURITY_SCHEME).apply {
        put("type", "http")
        put("scheme", "bearer")
        put("bearerFormat", "JWT")
    }
}

private fun ApplicationCall.serverUrl(): String {
    val origin = request.origin
    val host = origin.serverHost.toUrlHost()
    val port = origin.serverPort.takeUnless { value -> value.isDefaultPort(origin.scheme) }
    return buildString {
        append(origin.scheme)
        append("://")
        append(host)
        port?.let { value -> append(':').append(value) }
    }
}

private fun String.toUrlHost(): String =
    if (contains(':') && !startsWith('[')) "[$this]" else this

private fun Int.isDefaultPort(scheme: String): Boolean =
    (scheme.equals("http", ignoreCase = true) && this == 80) ||
        (scheme.equals("https", ignoreCase = true) && this == 443)

private object JacksonSchemaReflectionAdapter : SchemaReflectionAdapter {
    override fun isIgnored(property: KProperty1<*, *>): Boolean =
        super.isIgnored(property) ||
            property.findAnnotation<JsonIgnore>()?.value == true ||
            property.getter.findAnnotation<JsonIgnore>()?.value == true

    override fun getDiscriminatorProperty(kClass: KClass<*>): String = "type"
}

private val HTTP_METHODS = setOf("get", "post", "put", "patch", "delete", "head", "options")
private const val JWT_SECURITY_SCHEME = "jwt"
