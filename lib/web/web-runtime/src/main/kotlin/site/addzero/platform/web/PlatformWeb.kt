package site.addzero.platform.web

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.NullBody
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.application.install
import io.ktor.server.plugins.autohead.AutoHeadResponse
import io.ktor.server.plugins.calllogging.CallLogging
import io.ktor.server.plugins.conditionalheaders.ConditionalHeaders
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.ContentTransformationException
import io.ktor.server.plugins.MissingRequestParameterException
import io.ktor.server.plugins.ParameterConversionException
import io.ktor.server.plugins.cors.routing.CORS
import io.ktor.server.plugins.requestvalidation.RequestValidation
import io.ktor.server.plugins.requestvalidation.RequestValidationException
import io.ktor.server.plugins.partialcontent.PartialContent
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import io.ktor.server.routing.method
import io.ktor.server.routing.route
import io.ktor.server.sse.SSE
import io.ktor.server.websocket.WebSockets
import io.micrometer.prometheusmetrics.PrometheusConfig
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry
import io.ktor.server.metrics.micrometer.MicrometerMetrics
import site.addzero.platform.core.CommonResult
import site.addzero.platform.core.PlatformException
import java.util.UUID

fun Application.configurePlatformWeb(
    prometheusRegistry: PrometheusMeterRegistry = PrometheusMeterRegistry(PrometheusConfig.DEFAULT),
    exceptionDetailsEnabled: Boolean? = null,
    callContextProvider: RequestCallContextProvider? = null,
) {
    callContextProvider?.let { provider ->
        intercept(ApplicationCallPipeline.Setup) {
            provider.bind(context) { proceed() }
        }
    }
    val includeExceptionDetails = exceptionDetailsEnabled ?: environment.config
        .propertyOrNull(EXCEPTION_DETAILS_CONFIG_PATH)
        ?.getString()
        ?.toBooleanStrictOrNull()
        ?: true
    install(CommonResultResponse)
    install(AutoHeadResponse)
    install(ConditionalHeaders)
    install(PartialContent)
    install(ContentNegotiation) {
        jackson {
            configurePlatformJackson()
        }
    }
    install(CallLogging)
    install(RequestValidation)
    install(CORS) {
        allowMethod(HttpMethod.Get)
        allowMethod(HttpMethod.Post)
        allowMethod(HttpMethod.Put)
        allowMethod(HttpMethod.Patch)
        allowMethod(HttpMethod.Delete)
        allowMethod(HttpMethod.Options)
        allowHeader(HttpHeaders.Authorization)
        allowHeader(HttpHeaders.CacheControl)
        allowHeader(HttpHeaders.ContentType)
        allowHeader(HttpHeaders.IfModifiedSince)
        allowHeader(HttpHeaders.IfNoneMatch)
        allowHeader(HttpHeaders.IfRange)
        allowHeader(HttpHeaders.Pragma)
        allowHeader(HttpHeaders.Range)
        exposeHeader(HttpHeaders.AcceptRanges)
        exposeHeader(HttpHeaders.ContentLength)
        exposeHeader(HttpHeaders.ContentRange)
        exposeHeader(HttpHeaders.ContentDisposition)
        exposeHeader(HttpHeaders.ETag)
        exposeHeader(HttpHeaders.LastModified)
        exposeHeader(UNHANDLED_ERROR_REQUEST_ID_HEADER)
        allowHeader("tenant-id")
        allowHeader("visit-tenant-id")
        allowCredentials = true
        anyHost()
    }
    install(WebSockets) {
        pingPeriodMillis = 15_000
        timeoutMillis = 15_000
        maxFrameSize = 64 * 1024
        masking = false
    }
    install(SSE)
    install(MicrometerMetrics) {
        registry = prometheusRegistry
    }
    install(StatusPages) {
        exception<PlatformException> { call, cause ->
            val response = CommonResult.error<Unit>(cause.code, cause.message)
            call.respond(HttpStatusCode.OK, response)
        }
        exception<RequestValidationException> { call, cause ->
            val message = cause.reasons.joinToString("；")
            val response = CommonResult.error<Unit>(HttpStatusCode.BadRequest.value, message)
            call.respond(HttpStatusCode.OK, response)
        }
        exception<MissingRequestParameterException> { call, cause ->
            val message = "请求参数 ${cause.parameterName} 不能为空"
            call.respondRequestParameterError(message)
        }
        exception<ParameterConversionException> { call, cause ->
            val message = "请求参数 ${cause.parameterName} 格式错误"
            call.respondRequestParameterError(message)
        }
        exception<ContentTransformationException> { call, _ ->
            call.respondRequestBodyError()
        }
        exception<BadRequestException> { call, _ ->
            call.respondRequestBodyError()
        }
        exception<Throwable> { call, cause ->
            val requestId = UUID.randomUUID().toString()
            call.application.environment.log.error("未处理的请求异常，requestId=$requestId", cause)
            call.response.header(UNHANDLED_ERROR_REQUEST_ID_HEADER, requestId)
            val message = cause.clientMessage(requestId, includeExceptionDetails)
            val response = CommonResult.error<Unit>(HttpStatusCode.InternalServerError.value, message)
            call.respond(HttpStatusCode.OK, response)
        }
        status(HttpStatusCode.NotFound) { call, status ->
            val response = CommonResult.error<Unit>(status.value, "请求地址不存在")
            call.respond(HttpStatusCode.OK, response)
        }
    }
}

private suspend fun ApplicationCall.respondRequestParameterError(message: String) {
    val response = CommonResult.error<Unit>(HttpStatusCode.BadRequest.value, message)
    respond(HttpStatusCode.OK, response)
}

private suspend fun ApplicationCall.respondRequestBodyError() {
    val response = CommonResult.error<Unit>(
        HttpStatusCode.BadRequest.value,
        "请求体缺失、格式错误或 Content-Type 不受支持",
    )
    respond(HttpStatusCode.OK, response)
}

private fun Throwable.clientMessage(requestId: String, includeDetails: Boolean): String {
    if (!includeDetails) {
        return "系统异常，请求标识：$requestId"
    }
    return "请求标识：$requestId\n${stackTraceToString()}"
}

/** 注册以处理块末行表达式作为响应体的 GET 路由。 */
fun <T> Route.getMapping(
    path: String = "",
    body: suspend RoutingContext.() -> T,
): Route = responseMapping(HttpMethod.Get, path, body)

/** 注册以处理块末行表达式作为响应体的 POST 路由。 */
fun <T> Route.postMapping(
    path: String = "",
    body: suspend RoutingContext.() -> T,
): Route = responseMapping(HttpMethod.Post, path, body)

/** 注册以处理块末行表达式作为响应体的 PUT 路由。 */
fun <T> Route.putMapping(
    path: String = "",
    body: suspend RoutingContext.() -> T,
): Route = responseMapping(HttpMethod.Put, path, body)

/** 注册以处理块末行表达式作为响应体的 PATCH 路由。 */
fun <T> Route.patchMapping(
    path: String = "",
    body: suspend RoutingContext.() -> T,
): Route = responseMapping(HttpMethod.Patch, path, body)

/** 注册以处理块末行表达式作为响应体的 DELETE 路由。 */
fun <T> Route.deleteMapping(
    path: String = "",
    body: suspend RoutingContext.() -> T,
): Route = responseMapping(HttpMethod.Delete, path, body)

private fun <T> Route.responseMapping(
    method: HttpMethod,
    path: String,
    body: suspend RoutingContext.() -> T,
): Route = route(path) {
    method(method) {
        handle {
            val result = body()
            val response = result ?: NullBody
            call.respond(response)
        }
    }
}

const val UNHANDLED_ERROR_REQUEST_ID_HEADER = "X-Request-ID"

private const val EXCEPTION_DETAILS_CONFIG_PATH = "app.web.exceptionDetailsEnabled"
