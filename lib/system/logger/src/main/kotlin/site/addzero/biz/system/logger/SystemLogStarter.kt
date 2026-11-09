package site.addzero.biz.system.logger

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.http.content.TextContent
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.hooks.CallFailed
import io.ktor.server.application.hooks.CallSetup
import io.ktor.server.application.hooks.ReceiveRequestBytes
import io.ktor.server.application.hooks.ResponseBodyReadyForSend
import io.ktor.server.application.hooks.ResponseSent
import io.ktor.server.application.install
import io.ktor.server.plugins.origin
import io.ktor.server.request.httpMethod
import io.ktor.server.request.path
import io.ktor.server.request.uri
import io.ktor.util.AttributeKey
import io.ktor.utils.io.ByteReadChannel
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.CommonResult
import site.addzero.platform.web.callContext
import site.addzero.platform.web.platformObjectMapper
import site.addzero.starter.AppStarter
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper
import java.io.InputStream
import java.time.LocalDateTime
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

/**
 * 四张日志表的统一采集插件（登录 / 退出 / 操作 / API 访问 / API 错误）。
 *
 * 认证结果在登录路由上采集：用户名来自请求体，IP/UA 来自请求。成败依据 [CallFailed]
 * 捕获的业务异常与响应体 [CommonResult.code] 判定 —— 平台 StatusPages 会把异常统一转换为
 * HTTP 200 + CommonResult.error，HTTP 状态码无法区分成败。
 * 业务操作在 HTTP 写方法上采集，且只在最终业务码为 0 且未抛异常时落库：平台 4xx 是
 * 包络里的业务码而非 HTTP 状态，校验失败、被拒绝或未生效的操作不应混进「已执行的操作」，
 * 这类请求由 API 访问日志（result_code / result_msg）与错误日志承载，可按 trace_id 对齐。
 * API 访问/错误日志覆盖全部业务请求。
 *
 * 所有日志统一在 [ResponseSent] 投递到 [SystemLogCollector]，登录/退出/操作每请求至多一条，
 * 异常请求产生 1 条访问日志 + 1 条错误日志，各用独立的 AtomicBoolean 去重。
 *
 * 注意：生成实体经 V1004 继承重构后已无 `userType` 列，故不再写入该字段。
 */
@Named("systemLogStarter")
@Single
class SystemLogStarter(
    private val callContextProvider: CallContextProvider,
    private val settings: SystemLogSettings,
    private val collector: SystemLogCollector,
) : AppStarter {
    override val order: Int
        get() = 100

    /** 总开关：关闭后整个插件不安装，四张表都不再自动写入。 */
    override val enabled: Boolean
        get() = settings.enabled

    override fun install(target: Application) {
        val catalog = ApiOperationNameCatalog()
        target.install(SystemLogPlugin) {
            this.settings = this@SystemLogStarter.settings
            this.collector = this@SystemLogStarter.collector
            this.callContextProvider = this@SystemLogStarter.callContextProvider
            this.catalog = catalog
        }
        // 名称索引只在启动阶段构建：契约来自 Koin（与 OpenAPI 同源），业务 SPI 在此查库预热。
        // install 立即刷一次保证测试宿主也有索引，ApplicationStarted 再刷一次覆盖启动期新注册的
        // 契约/菜单；两次都是幂等的整索引替换，请求链路永远只读内存。
        val koin = target.getKoin()
        val log = target.environment.log
        val refreshCatalog = {
            val report = runCatching { catalog.refresh(koin) }.getOrElse { error ->
                log.warn("系统日志名称索引刷新失败，保留上一版索引：${error.message}")
                null
            }
            if (report != null) {
                log.info(
                    "系统日志名称索引：契约 ${report.contracts} 个 / 契约路径 ${report.contractPaths} 条 / " +
                        "自定义操作 ${report.customOperations} 个 / 业务 SPI ${report.resolvers} 个",
                )
                report.failures.forEach { failure -> log.warn("系统日志名称索引：$failure") }
            }
        }
        refreshCatalog()
        target.monitor.subscribe(ApplicationStarted) { refreshCatalog() }
        // DatabaseStarter 在 ApplicationStopped 关闭数据源，flush 必须更早。
        target.monitor.subscribe(ApplicationStopping) {
            log.info("系统日志名称解析：${catalog.summary()}")
            collector.closeAndFlush(settings.shutdownFlushMs)
            log.info("系统日志采集已停止：${collector.summary()}")
        }
    }
}

internal class SystemLogPluginConfig {
    lateinit var settings: SystemLogSettings
    lateinit var collector: SystemLogCollector
    lateinit var callContextProvider: CallContextProvider
    lateinit var catalog: ApiOperationNameCatalog
}

private val LOGIN_PATHS = setOf("/system/auth/login", "/system/auth/sms-login")
private val LOGOUT_PATHS = setOf("/system/auth/logout")
private val EXCLUDED_OPERATION_PREFIXES = listOf(
    "/system/auth",
    "/actuator",
    "/studio",
    "/openapi",
)
private val WRITE_METHODS = setOf("POST", "PUT", "DELETE", "PATCH")
private const val MAX_BODY_BYTES = 64 * 1024
private const val MAX_ACTION_CHARS = 4096
private const val MAX_RESULT_MSG_CHARS = 500
private const val MASKED_VALUE = "***"
private const val TRACE_ID_HEADER = "X-Request-Id"
private val STATIC_EXTENSIONS = setOf(
    ".js", ".css", ".map", ".ico", ".svg", ".png", ".jpg", ".jpeg", ".gif",
    ".webp", ".woff", ".woff2", ".ttf", ".html", ".htm",
)
private val FRAMEWORK_FRAME_PREFIXES = listOf(
    "kotlin.", "kotlinx.", "io.ktor.", "java.", "javax.", "jdk.", "sun.",
    "org.babyfish.jimmer.", "org.jetbrains.",
)

/**
 * 请求体中不落库的凭据类键名。匹配时忽略大小写与非字母数字字符，
 * 因此 `userPassword`、`confirm_password`、`access_token` 等变体同样会被脱敏。
 */
private val SENSITIVE_KEYS = setOf(
    "password", "oldpassword", "newpassword", "confirmpassword",
    "token", "accesstoken", "refreshtoken", "secret", "clientsecret", "privatekey",
    "captcha", "captchaverification", "verificationcode", "smscode",
    "authorization", "cookie", "credential",
)

/**
 * 去掉 API 前缀段（如 /admin-api、/app-api），返回业务路径。
 * 平台通过 app.web.apiPrefix 给所有路由加前缀，日志匹配必须基于去前缀后的业务路径。
 */
private fun stripApiPrefix(path: String): String {
    if (!path.startsWith("/")) return path
    val secondSlash = path.indexOf('/', 1)
    val firstSegment = if (secondSlash == -1) path else path.substring(0, secondSlash)
    return if (firstSegment.endsWith("-api")) {
        if (secondSlash == -1) "/" else path.substring(secondSlash)
    } else {
        path
    }
}

private val REQUEST_BODY_CAPTURE_KEY = AttributeKey<SystemLogRequestBodyCapture>("SystemLogBodyCapture")
private val AUTH_LOG_STATE_KEY = AttributeKey<SystemLogAuthLogState>("SystemLogAuthLogState")
private val API_LOG_STATE_KEY = AttributeKey<SystemLogApiLogState>("SystemLogApiLogState")
private val OPERATION_LOG_STATE_KEY = AttributeKey<SystemLogOperationState>("SystemLogOperationState")

private enum class AuthLogKind { LOGIN, LOGOUT }

/** 认证日志快照。必须在响应钩子阶段取好，ResponseSent 时调用上下文已不可用。 */
private data class AuthLogSnapshot(
    val kind: AuthLogKind,
    val username: String?,
    val userId: Long?,
    val userIp: String,
    val userAgent: String?,
    val tenantId: Long?,
    val logType: Int,
)

/** 单个请求的认证日志状态，由三个钩子共享；[emitted] 保证至多落库一条。 */
private class SystemLogAuthLogState {
    val emitted = AtomicBoolean(false)

    @Volatile
    var failed: Boolean = false

    @Volatile
    var responseCode: Int? = null

    @Volatile
    var snapshot: AuthLogSnapshot? = null
}

private fun ApplicationCall.authLogState(): SystemLogAuthLogState =
    attributes.getOrNull(AUTH_LOG_STATE_KEY) ?: SystemLogAuthLogState().also { attributes.put(AUTH_LOG_STATE_KEY, it) }

/**
 * 单个请求的操作日志状态。快照在 onCallRespond 取好，但成败必须等响应真正发出才能判定：
 * StatusPages 会把参数校验异常兜底成 HTTP 200 + `CommonResult.error(400, ...)`，
 * Transform 阶段看不到最终业务码。因此统一在 ResponseSent 决定是否投递，
 * [emitted] 保证至多一条。
 */
private class SystemLogOperationState {
    val emitted = AtomicBoolean(false)

    @Volatile
    var failed: Boolean = false

    @Volatile
    var responseCode: Int? = null

    @Volatile
    var snapshot: SystemLogEvent.Operation? = null
}

private fun ApplicationCall.operationLogState(): SystemLogOperationState =
    attributes.getOrNull(OPERATION_LOG_STATE_KEY)
        ?: SystemLogOperationState().also { attributes.put(OPERATION_LOG_STATE_KEY, it) }

/** 只审计会改变数据的请求；认证与平台内部端点排除。 */
private fun isOperationRequest(path: String, method: String): Boolean =
    method in WRITE_METHODS && !EXCLUDED_OPERATION_PREFIXES.any { path.startsWith(it) }

/**
 * 单个请求的 API 日志状态。计时起点在 [CallSetup]，用户/租户在响应钩子快照，
 * 响应体与异常在 [CallFailed] / onCallRespond 里解析，[ResponseSent] 只读它组装事件。
 */
private class SystemLogApiLogState(
    val traceId: String,
    val startNano: Long,
    val beginTime: LocalDateTime,
    val method: String,
    val requestUrl: String,
    val userIp: String,
    val userAgent: String,
    val eligible: Boolean,
    val operateModule: String,
    val operateName: String,
    val operateType: Int,
) {
    @Volatile
    var userId: Long? = null

    @Volatile
    var tenantId: Long? = null

    @Volatile
    var resultCode: Int? = null

    @Volatile
    var resultMsg: String? = null

    @Volatile
    var requestParams: String? = null

    @Volatile
    var responseSnapshot: String? = null

    @Volatile
    var exception: ApiExceptionInfo? = null

    val accessEmitted = AtomicBoolean(false)
    val errorEmitted = AtomicBoolean(false)
}

private val SystemLogPlugin = createApplicationPlugin(
    name = "SystemLog",
    createConfiguration = ::SystemLogPluginConfig,
) {
    val settings = pluginConfig.settings
    val collector = pluginConfig.collector
    val callContextProvider = pluginConfig.callContextProvider
    val catalog = pluginConfig.catalog
    val mapper: ObjectMapper = platformObjectMapper()

    collector.warnSink = { message -> environment.log.warn(message) }

    on(CallSetup) { call ->
        val rawPath = call.request.path()
        val path = stripApiPrefix(rawPath)
        val method = call.request.httpMethod.value
        val operationCandidate = isOperationRequest(path, method)
        val eligible = settings.apiLogEnabled &&
            method != "OPTIONS" &&
            method != "HEAD" &&
            path != "/" &&
            !isStaticResource(rawPath) &&
            !settings.apiLogExcludedPrefixes.any { path.startsWith(it) } &&
            (settings.sampleRate >= 1.0 || Random.nextDouble() < settings.sampleRate)
        // 两类日志都不会写的请求（平台内部端点、静态资源等）仍要解析名称供状态对象使用，
        // 但不计入名称命中统计，否则停机日志的「待登记路径」会被这些无关端点灌满。
        val (operateModule, operateName, operateType) =
            resolveApiOperateMetadata(catalog, path, method, track = eligible || operationCandidate)
        call.attributes.put(
            API_LOG_STATE_KEY,
            SystemLogApiLogState(
                traceId = call.request.headers[TRACE_ID_HEADER]?.trim()?.takeIf(String::isNotEmpty)
                    ?: UUID.randomUUID().toString(),
                startNano = System.nanoTime(),
                beginTime = LocalDateTime.now(),
                method = method,
                requestUrl = sanitizeQuery(call.request.uri, settings.maxBodyChars),
                userIp = call.userIp(),
                userAgent = truncate(call.request.headers[HttpHeaders.UserAgent].orEmpty(), settings.maxBodyChars),
                eligible = eligible,
                operateModule = operateModule,
                operateName = operateName,
                operateType = operateType,
            ),
        )
    }

    on(ReceiveRequestBytes) { call, body ->
        val path = stripApiPrefix(call.request.path())
        val isWriteOperation = isOperationRequest(path, call.request.httpMethod.value)
        val apiState = call.attributes.getOrNull(API_LOG_STATE_KEY)
        // 登录取用户名、写操作取 bizId/action、API 日志取请求参数；三者共用一次捕获，避免双重包装。
        val captureForApi = apiState?.eligible == true && isJsonRequest(call)
        if (path in LOGIN_PATHS || isWriteOperation || captureForApi) {
            val capture = SystemLogRequestBodyCapture(MAX_BODY_BYTES)
            call.attributes.put(REQUEST_BODY_CAPTURE_KEY, capture)
            SystemLogCapturingByteReadChannel(body, capture)
        } else {
            body
        }
    }

    onCallRespond { call, body ->
        val path = stripApiPrefix(call.request.path())
        val ip = call.request.origin.remoteHost
        val ua = call.request.headers[HttpHeaders.UserAgent]
        val ctx = call.logCallContext(callContextProvider)
        val bodyBytes = call.attributes.getOrNull(REQUEST_BODY_CAPTURE_KEY)?.bytes()
        val apiState = call.attributes.getOrNull(API_LOG_STATE_KEY)

        // API 日志的上下文与响应快照先取，后面的认证/操作分支不能因提前跳过而影响它。
        if (apiState != null) {
            ctx.userId?.let { apiState.userId = it }
            apiState.tenantId = ctx.visitTenantId ?: settings.defaultTenantId
            if (apiState.eligible) {
                val (code, msg) = responseInfo(mapper, body)
                apiState.resultCode = code
                apiState.resultMsg = sanitizeResultMsg(msg)
                apiState.responseSnapshot = responseSnapshot(mapper, body, settings.maxBodyChars)
                apiState.requestParams = buildRequestParams(
                    mapper,
                    apiState.requestUrl.substringAfter('?', ""),
                    bodyBytes,
                    settings.maxBodyChars,
                )
            }
        }

        when {
            path in LOGIN_PATHS || path in LOGOUT_PATHS -> {
                val isLogout = path in LOGOUT_PATHS
                // 只记录快照与响应业务码，成败由 ResponseSent 汇总 CallFailed 后统一判定。
                call.authLogState().apply {
                    responseCode = responseCodeOf(mapper, body)
                    snapshot = AuthLogSnapshot(
                        kind = if (isLogout) AuthLogKind.LOGOUT else AuthLogKind.LOGIN,
                        username = if (isLogout) null else bodyBytes?.let { parseLoginName(mapper, it) },
                        userId = ctx.userId,
                        userIp = ip,
                        userAgent = ua,
                        tenantId = ctx.visitTenantId,
                        logType = when {
                            isLogout -> SystemLogRecorder.LOGOUT_LOG_TYPE
                            path == "/system/auth/sms-login" -> SystemLogRecorder.LOGIN_TYPE_SMS
                            else -> SystemLogRecorder.LOGIN_TYPE_PASSWORD
                        },
                    )
                }
            }

            isOperationRequest(path, call.request.httpMethod.value) -> {
                val userId = ctx.userId
                if (userId != null) {
                    val method = call.request.httpMethod.value
                    // 与 API 访问日志共用 CallSetup 的同一份推导结果，保证「操作模块/操作名/操作类型」
                    // 在两张日志里语义与取值完全一致，不再各自按路径另算一套。
                    val (operateModule, operateName, operateType) = apiState?.let {
                        Triple(it.operateModule, it.operateName, it.operateType)
                    } ?: resolveApiOperateMetadata(catalog, path, method)
                    val bizId = extractBizId(mapper, bodyBytes, path)
                    val actionContent = buildActionContent(mapper, bodyBytes, path)
                    // 只组装快照，不立即落库：最终业务码要等响应发出后才能确认。
                    call.operationLogState().apply {
                        responseCode = responseCodeOf(mapper, body)
                        snapshot = SystemLogEvent.Operation(
                            userId = userId,
                            tenantId = ctx.visitTenantId,
                            type = operateModule,
                            subType = operateName,
                            action = actionContent,
                            bizId = bizId,
                            requestMethod = method,
                            requestUrl = path,
                            userIp = ip,
                            userAgent = ua,
                            operationType = legacyOperationType(method),
                            operationTypeDesc = OPERATE_TYPE_LABELS[operateType] ?: "其他",
                            traceId = apiState?.traceId,
                        )
                    }
                }
            }
        }
    }

    /**
     * 读取最终发往客户端的响应内容。
     *
     * onCallRespond 位于 send pipeline 的 Transform 阶段，本插件安装晚于 ContentNegotiation
     * （WebStarter.order=0，本 Starter 为 100），此时 subject 通常已被转换为 [OutgoingContent]，
     * 无法再序列化出文本；[ResponseBodyReadyForSend] 位于 After 阶段，拿到最终载荷。
     * 平台的 ContentNegotiation 已关闭 streamBody，常规 JSON 响应是 [TextContent]，可直接读取；
     * 少数流式/二进制载荷不可回读，此时保留 Transform 阶段快照，二者皆无时写入占位说明。
     * 操作日志的最终业务码同样在此修正，供 ResponseSent 判定操作是否真正成功。
     */
    on(ResponseBodyReadyForSend) { call, content ->
        val apiState = call.attributes.getOrNull(API_LOG_STATE_KEY)
        val operationState = call.attributes.getOrNull(OPERATION_LOG_STATE_KEY)
        val apiEligible = apiState?.eligible == true
        // 只有需要落库的请求才解析最终载荷，避免给日志页面/静态资源等无关请求增加 JSON 解析开销。
        if (apiEligible || operationState?.snapshot != null) {
            val raw = readableResponseText(content)
            if (!raw.isNullOrBlank()) {
                // 最终包络里的业务码比 Transform 阶段的原始对象更准确，解析成功才覆盖。
                val (code, msg) = responseInfoFromText(mapper, raw)
                if (code != null) {
                    operationState?.responseCode = code
                    if (apiState != null && apiEligible) {
                        apiState.resultCode = code
                        sanitizeResultMsg(msg)?.let { apiState.resultMsg = it }
                    }
                }
                if (apiState != null && apiEligible) {
                    apiState.responseSnapshot = sanitizeResponseText(mapper, raw, settings.maxBodyChars)
                }
            } else if (apiState != null && apiEligible && apiState.responseSnapshot == null) {
                apiState.responseSnapshot = "<streamed or non-text response omitted>"
            }
        }
    }

    on(CallFailed) { call, cause ->
        val path = stripApiPrefix(call.request.path())
        if (path in LOGIN_PATHS || path in LOGOUT_PATHS) {
            // 认证失败一律以异常形式抛出，此钩子早于 StatusPages 的错误响应执行。
            // 这里只打标记、不落库，避免在响应尚未发出时抢先写成成功记录。
            call.authLogState().failed = true
        }
        if (isOperationRequest(path, call.request.httpMethod.value)) {
            // 写请求抛异常会被 StatusPages 兜底成 HTTP 200 + 业务错误码，
            // 该请求没有真正执行成功，操作日志不应留痕。
            call.operationLogState().failed = true
        }
        val apiState = call.attributes.getOrNull(API_LOG_STATE_KEY)
        if (apiState != null && apiState.eligible) {
            val ctx = call.logCallContext(callContextProvider)
            ctx.userId?.let { apiState.userId = it }
            apiState.tenantId = ctx.visitTenantId ?: settings.defaultTenantId
            apiState.exception = exceptionInfo(cause, settings.maxStackTraceChars, settings.maxBodyChars)
        }
    }

    on(ResponseSent) { call ->
        val authState = call.attributes.getOrNull(AUTH_LOG_STATE_KEY)
        if (authState != null) {
            val snapshot = authState.snapshot
            if (snapshot != null && authState.emitted.compareAndSet(false, true)) {
                val code = authState.responseCode
                val failed = authState.failed || (code != null && code != CommonResult.SUCCESS_CODE)
                val result = if (failed) SystemLogRecorder.LOGIN_FAILURE else SystemLogRecorder.LOGIN_SUCCESS
                val requestState = call.attributes.getOrNull(API_LOG_STATE_KEY)
                collector.emit(
                    when (snapshot.kind) {
                        AuthLogKind.LOGIN -> SystemLogEvent.Login(
                            username = snapshot.username,
                            result = result,
                            userId = snapshot.userId,
                            userIp = snapshot.userIp,
                            userAgent = snapshot.userAgent,
                            tenantId = snapshot.tenantId,
                            logType = snapshot.logType,
                            traceId = requestState?.traceId,
                            requestMethod = requestState?.method,
                            requestUrl = requestState?.requestUrl,
                        )
                        AuthLogKind.LOGOUT -> SystemLogEvent.Logout(
                            userId = snapshot.userId,
                            result = result,
                            userIp = snapshot.userIp,
                            userAgent = snapshot.userAgent,
                            tenantId = snapshot.tenantId,
                            traceId = requestState?.traceId,
                        )
                    },
                )
            }
        }

        val apiState = call.attributes.getOrNull(API_LOG_STATE_KEY)

        // 操作日志只保留真正执行成功的写操作。400/403/500 等在平台里都是包络业务码
        // （StatusPages 统一返回 HTTP 200 + CommonResult.error），不能看 HTTP 状态；
        // 失败请求仍会写访问日志（含 result_code / result_msg），异常另写错误日志。
        val operationState = call.attributes.getOrNull(OPERATION_LOG_STATE_KEY)
        if (operationState != null) {
            val snapshot = operationState.snapshot
            if (snapshot != null && operationState.emitted.compareAndSet(false, true)) {
                val code = operationState.responseCode ?: apiState?.resultCode
                // code 为 null 表示非包络响应（如导出文件），这类写操作同样是有效操作。
                val succeeded = !operationState.failed &&
                    apiState?.exception == null &&
                    (code == null || code == CommonResult.SUCCESS_CODE)
                if (succeeded) {
                    collector.emit(snapshot)
                }
            }
        }

        if (apiState != null && apiState.eligible) {
            // 最后一道兜底：极端异常路径下前两个钩子都没取到身份时，再从 call 自身解析一次。
            if (apiState.userId == null) {
                val fallback = call.logCallContext(callContextProvider)
                fallback.userId?.let { apiState.userId = it }
                fallback.visitTenantId?.let { apiState.tenantId = it }
            }
            val endTime = LocalDateTime.now()
            val elapsedMs = (System.nanoTime() - apiState.startNano) / 1_000_000
            val duration = elapsedMs.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()
            val exception = apiState.exception
            val resultCode = apiState.resultCode
                ?: if (exception != null) HttpStatusCode.InternalServerError.value else CommonResult.SUCCESS_CODE
            val resultMsg = sanitizeResultMsg(apiState.resultMsg ?: exception?.message)
            if (apiState.accessEmitted.compareAndSet(false, true)) {
                collector.emit(
                    SystemLogEvent.ApiAccess(
                        applicationName = settings.applicationName,
                        beginTime = apiState.beginTime,
                        endTime = endTime,
                        duration = duration,
                        requestMethod = apiState.method,
                        requestUrl = apiState.requestUrl,
                        requestParams = apiState.requestParams,
                        responseBody = apiState.responseSnapshot,
                        operateModule = apiState.operateModule,
                        operateName = apiState.operateName,
                        operateType = apiState.operateType,
                        resultCode = resultCode,
                        resultMsg = resultMsg,
                        userIp = apiState.userIp,
                        userAgent = apiState.userAgent,
                        userId = apiState.userId,
                        tenantId = apiState.tenantId,
                        traceId = apiState.traceId,
                    ),
                )
            }
            if (exception != null && apiState.errorEmitted.compareAndSet(false, true)) {
                collector.emit(
                    SystemLogEvent.ApiError(
                        applicationName = settings.applicationName,
                        exception = exception,
                        requestMethod = apiState.method,
                        requestUrl = apiState.requestUrl,
                        requestParams = apiState.requestParams.orEmpty(),
                        userIp = apiState.userIp,
                        userAgent = apiState.userAgent,
                        userId = apiState.userId,
                        tenantId = apiState.tenantId,
                        traceId = apiState.traceId,
                    ),
                )
            }
        }
    }
}

/** 判定响应是否为可记录的文本类载荷；HTML 页面、文件、图片、Excel 等不落库。 */
private fun isTextualContent(content: OutgoingContent): Boolean {
    val type = content.contentType ?: return true
    val sub = type.contentSubtype.lowercase()
    if ("html" in sub) return false
    return type.contentType.equals("text", ignoreCase = true) ||
        "json" in sub || "xml" in sub || "text" in sub ||
        "form-urlencoded" in sub || "javascript" in sub
}

/** 只读取可重复读取的文本/字节内容；流式内容（ReadChannel/WriteChannel）读取会消费响应，直接跳过。 */
private fun readableResponseText(content: OutgoingContent): String? =
    if (!isTextualContent(content)) {
        null
    } else {
        when (content) {
            is TextContent -> content.text
            is OutgoingContent.ByteArrayContent -> runCatching { content.bytes().decodeToString() }.getOrNull()
            else -> null
        }
    }

/** 对已序列化的响应文本递归脱敏后截断；非 JSON 文本原样截断。 */
private fun sanitizeResponseText(mapper: ObjectMapper, raw: String, maxChars: Int): String {
    val sanitized = runCatching {
        val parsed = mapper.readValue(raw, object : TypeReference<Any>() {})
        mapper.writeValueAsString(sanitizeValue(parsed))
    }.getOrDefault(raw)
    return truncate(sanitized, maxChars)
}

/** 从最终响应文本解析平台包络的 code/msg。 */
private fun responseInfoFromText(mapper: ObjectMapper, raw: String): Pair<Int?, String?> {
    val map = runCatching {
        mapper.readValue(raw, object : TypeReference<Map<String, Any?>>() {})
    }.getOrNull() ?: return null to null
    val code = (map["code"] as? Number)?.toInt() ?: map["code"]?.toString()?.toIntOrNull()
    return code to map["msg"]?.toString()
}

/**
 * 响应体若仍是 CommonResult 可直接读业务码；本插件安装晚于 ContentNegotiation，
 * 登录响应在 Transform 阶段通常已是序列化的 TextContent，需从最终包络文本解析。
 */
private fun responseCodeOf(mapper: ObjectMapper, body: Any?): Int? = when {
    body is CommonResult<*> -> body.code
    body is OutgoingContent -> readableResponseText(body)?.let { responseInfoFromText(mapper, it).first }
    else -> null
}

/** 读取业务码与提示。平台成功包络是 `{code,msg,data}`，非包络响应返回空。 */
private fun responseInfo(mapper: ObjectMapper, body: Any?): Pair<Int?, String?> {
    if (body == null) return null to null
    if (body is CommonResult<*>) return body.code to body.msg
    // 本插件晚于 ContentNegotiation 安装，Transform 阶段常见载荷已是 TextContent。
    if (body is OutgoingContent) {
        val text = readableResponseText(body) ?: return null to null
        return responseInfoFromText(mapper, text)
    }
    val map = runCatching {
        val json = mapper.writeValueAsString(body)
        mapper.readValue(json, object : TypeReference<Map<String, Any?>>() {})
    }.getOrNull() ?: return null to null
    val code = (map["code"] as? Number)?.toInt() ?: map["code"]?.toString()?.toIntOrNull()
    return code to map["msg"]?.toString()
}

/** 序列化响应体并递归脱敏；传输型载荷（文件流、字节）不记内容。 */
private fun responseSnapshot(mapper: ObjectMapper, body: Any?, maxChars: Int): String? {
    if (body == null) return null
    // Transform 阶段若已是最终文本载荷，直接记录，避免只依赖 After 阶段。
    if (body is OutgoingContent) {
        return readableResponseText(body)?.let { sanitizeResponseText(mapper, it, maxChars) }
    }
    if (body is ByteArray ||
        body is ByteReadChannel ||
        body is InputStream ||
        body is HttpStatusCode
    ) {
        return null
    }
    val json = runCatching { mapper.writeValueAsString(body) }.getOrNull()
        ?: return "<unserializable response>"
    val sanitized = runCatching {
        val parsed = mapper.readValue(json, object : TypeReference<Any>() {})
        mapper.writeValueAsString(sanitizeValue(parsed))
    }.getOrDefault(json)
    return truncate(sanitized, maxChars)
}

/** 请求参数 = 已脱敏的 query + 已脱敏的 JSON body，统一截断。 */
private fun buildRequestParams(
    mapper: ObjectMapper,
    query: String,
    body: ByteArray?,
    maxChars: Int,
): String {
    if (query.isBlank() && (body == null || body.isEmpty())) return ""
    val bodyValue = body?.let { bytes ->
        val text = runCatching { bytes.decodeToString() }.getOrNull()
            ?: return@let "<binary body omitted, ${bytes.size} bytes>"
        runCatching {
            val parsed = mapper.readValue(text, object : TypeReference<Any>() {})
            sanitizeValue(parsed)
        }.getOrNull() ?: "<non-json body omitted, ${bytes.size} bytes>"
    }
    val payload = mapOf("query" to query.takeIf(String::isNotBlank), "body" to bodyValue)
    val json = runCatching { mapper.writeValueAsString(payload) }
        .getOrDefault("{\"query\":\"$query\"}")
    return truncate(json, maxChars)
}

private fun isSensitiveKey(key: String): Boolean {
    val normalized = key.lowercase().filter { it.isLetterOrDigit() }
    return normalized.isNotEmpty() && SENSITIVE_KEYS.any { normalized.contains(it) }
}

private fun sanitizeValue(value: Any?): Any? = when (value) {
    is Map<*, *> -> value.entries.associate { (key, nested) ->
        val name = key?.toString().orEmpty()
        name to if (isSensitiveKey(name)) MASKED_VALUE else sanitizeValue(nested)
    }
    is List<*> -> value.map(::sanitizeValue)
    else -> value
}

private fun truncate(text: String, maxChars: Int): String =
    if (text.length <= maxChars) {
        text
    } else {
        text.take(maxChars) + "...(truncated, original ${text.length} chars)"
    }

/**
 * 失败请求的错误响应发生在 RequestCallContextProvider 的 withContext 之外：
 * ThreadLocal 已恢复，provider.current 退化为无身份的空上下文，user_id / visitTenantId 会丢。
 * 此时回退到 ApplicationCall.callContext()（读 call attributes 缓存或 Ktor principal），并用 runCatching
 * 隔离其租户头校验异常，保证日志钩子自身不抛错、不影响响应。
 */
private fun ApplicationCall.logCallContext(provider: CallContextProvider): CallContext {
    val fromProvider = provider.current
    if (fromProvider.userId != null) return fromProvider
    return runCatching { callContext() }.getOrDefault(fromProvider)
}

/** 结果提示压成单行摘要并截断，避免异常长文本与换行撑破列表单元格。 */
private fun sanitizeResultMsg(msg: String?): String? =
    msg?.replace(WHITESPACE_REGEX, " ")?.trim()?.takeIf(String::isNotEmpty)
        ?.let { truncate(it, MAX_RESULT_MSG_CHARS) }

private val WHITESPACE_REGEX = Regex("\\s+")

/** query 中的敏感参数（如 ?token=xxx）同样脱敏，避免凭据落到 request_url。 */
private fun sanitizeQuery(uri: String, maxChars: Int): String {
    val qIndex = uri.indexOf('?')
    if (qIndex == -1 || qIndex == uri.length - 1) return truncate(uri, maxChars)
    val masked = uri.substring(qIndex + 1).split('&').joinToString("&") { pair ->
        val key = pair.substringBefore('=')
        if (isSensitiveKey(key)) "$key=$MASKED_VALUE" else pair
    }
    return truncate("${uri.substring(0, qIndex)}?$masked", maxChars)
}

private fun isStaticResource(path: String): Boolean {
    val name = path.substringAfterLast('/')
    val dot = name.lastIndexOf('.')
    return dot >= 0 && name.substring(dot).lowercase() in STATIC_EXTENSIONS
}

private fun isJsonRequest(call: ApplicationCall): Boolean =
    call.request.headers[HttpHeaders.ContentType]?.contains("json", ignoreCase = true) == true

private fun ApplicationCall.userIp(): String =
    request.headers["X-Forwarded-For"]?.substringBefore(',')?.trim()?.takeIf(String::isNotEmpty)
        ?: request.headers["X-Real-IP"]?.trim()?.takeIf(String::isNotEmpty)
        ?: request.origin.remoteHost

/** 递归取根因，限制深度防止异常链成环。 */
private fun rootCauseOf(cause: Throwable): Throwable {
    var current = cause
    repeat(16) {
        val next = current.cause ?: return current
        if (next === current) return current
        current = next
    }
    return current
}

/** 取第一个非框架栈帧，定位业务代码位置；取不到时用首帧并给 -1 行号。 */
private fun exceptionInfo(cause: Throwable, maxStackChars: Int, maxTextChars: Int): ApiExceptionInfo {
    val root = rootCauseOf(cause)
    val frames = cause.stackTrace
    val frame = frames.firstOrNull { candidate ->
        FRAMEWORK_FRAME_PREFIXES.none { candidate.className.startsWith(it) }
    } ?: frames.firstOrNull()
    val fallbackName = cause::class.java.simpleName
    return ApiExceptionInfo(
        time = LocalDateTime.now(),
        name = truncate(cause::class.java.name, maxTextChars),
        message = truncate(cause.message ?: fallbackName, maxTextChars),
        rootMessage = truncate(root.message ?: cause.message ?: fallbackName, maxTextChars),
        stackTrace = truncate(cause.stackTraceToString(), maxStackChars),
        className = truncate(frame?.className ?: cause::class.java.name, maxTextChars),
        fileName = truncate(frame?.fileName ?: "<unknown>", maxTextChars),
        methodName = truncate(frame?.methodName ?: "<unknown>", maxTextChars),
        lineNumber = frame?.lineNumber ?: -1,
    )
}

/**
 * 请求体写入操作日志前先脱敏再截断。
 *
 * 业务写操作（用户创建、改密等）的请求体常含明文口令与令牌，不能原文入库；
 * 非 JSON 请求体（表单、文件流）同样可能携带凭据，只记录占位说明。
 * 无请求体时回退为业务路径，便于定位操作。
 */
private fun buildActionContent(mapper: ObjectMapper, body: ByteArray?, path: String): String {
    if (body == null || body.isEmpty()) return path
    val text = runCatching { body.decodeToString() }.getOrNull() ?: return "<binary body omitted>"
    if (text.isBlank()) return path
    val sanitized = runCatching {
        val parsed = mapper.readValue(text, object : TypeReference<Any>() {})
        mapper.writeValueAsString(sanitizeValue(parsed))
    }.getOrNull() ?: return "<non-json body omitted, ${body.size} bytes>"
    return truncate(sanitized, MAX_ACTION_CHARS)
}

private fun parseLoginName(mapper: ObjectMapper, body: ByteArray): String? =
    runCatching {
        val map = mapper.readValue(body.decodeToString(), object : TypeReference<Map<String, Any?>>() {})
        (map["username"] as? String)?.takeIf { it.isNotBlank() }
            ?: (map["mobile"] as? String)?.takeIf { it.isNotBlank() }
    }.getOrNull()

/**
 * `extra.operationType` 沿用 LoggerPageQueries 约定的英文值（create/update/delete/query），
 * 供 `operator()` / `operateTime()` 判定创建人/修改人与操作时间；页面展示的操作类型中文
 * 改由字典整数经 [OPERATE_TYPE_LABELS] 映射后写入 `extra.operationTypeDesc`。
 */
private fun legacyOperationType(method: String): String = when (method) {
    "POST" -> "create"
    "PUT", "PATCH" -> "update"
    "DELETE" -> "delete"
    else -> "query"
}

/**
 * 访问日志的操作分类，取值对应 `infra_operate_type` 字典：
 * 0 其它 / 1 查询 / 2 新增 / 3 修改 / 4 删除 / 5 导出 / 6 导入。
 */
private const val OPERATE_TYPE_OTHER = 0
private const val OPERATE_TYPE_QUERY = 1
private const val OPERATE_TYPE_CREATE = 2
private const val OPERATE_TYPE_UPDATE = 3
private const val OPERATE_TYPE_DELETE = 4
private const val OPERATE_TYPE_EXPORT = 5
private const val OPERATE_TYPE_IMPORT = 6

/** `infra_operate_type` 字典的中文标签，供操作日志 `extra.operationTypeDesc` 直接显示。 */
private val OPERATE_TYPE_LABELS = mapOf(
    OPERATE_TYPE_OTHER to "其他",
    OPERATE_TYPE_QUERY to "查询",
    OPERATE_TYPE_CREATE to "新增",
    OPERATE_TYPE_UPDATE to "修改",
    OPERATE_TYPE_DELETE to "删除",
    OPERATE_TYPE_EXPORT to "导出",
    OPERATE_TYPE_IMPORT to "导入",
)

/**
 * 操作模块 / 操作名由 [ApiOperationNameCatalog] 给出（低代码运行时契约优先、业务 SPI 兜底、
 * 最后回退原始路径段），平台不再维护任何业务模块中文名映射；操作分类则是
 * `infra_operate_type` 字典整数，只由 HTTP 方法与路径动作关键词推导。两者相互独立，
 * 名称翻译不影响操作类型。访问日志与操作日志共用这一份结果，取值完全一致。
 */
private fun resolveApiOperateMetadata(
    catalog: ApiOperationNameCatalog,
    path: String,
    method: String,
    track: Boolean = true,
): Triple<String, String, Int> {
    val resolved = catalog.resolve(path, method, track)
    return Triple(resolved.moduleName, resolved.operationName, resolveOperateType(path, method))
}

/** 导出/导入按路径动作关键词优先，其余按 HTTP 方法映射到 `infra_operate_type` 字典整数。 */
private fun resolveOperateType(path: String, method: String): Int {
    val action = path.trim('/').split('/').lastOrNull()?.lowercase().orEmpty()
    return when {
        "export" in action || "download" in action -> OPERATE_TYPE_EXPORT
        "import" in action || "upload" in action -> OPERATE_TYPE_IMPORT
        method == "DELETE" -> OPERATE_TYPE_DELETE
        method == "PUT" || method == "PATCH" -> OPERATE_TYPE_UPDATE
        method == "POST" -> OPERATE_TYPE_CREATE
        method == "GET" -> OPERATE_TYPE_QUERY
        else -> OPERATE_TYPE_OTHER
    }
}

/**
 * 从请求体 / 路径提取操作对象业务编号（bizId）。
 * 优先取请求体 JSON 的 `id` 字段（如 /system/user/update 的 body 含 id=userId），
 * 其次取路径末尾的数字段（如 /system/user/123），都没有则回退 0。
 */
private fun extractBizId(mapper: ObjectMapper, body: ByteArray?, path: String): Long {
    body?.let { bytes ->
        runCatching {
            val map = mapper.readValue(bytes.decodeToString(), object : TypeReference<Map<String, Any?>>() {})
            when (val id = map["id"]) {
                is Number -> id.toLong()
                is String -> id.toLongOrNull()
                else -> null
            }
        }.getOrNull()?.let { return it }
    }
    return path.trim('/').split('/').lastOrNull()?.toLongOrNull() ?: 0L
}
