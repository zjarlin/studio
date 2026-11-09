package site.addzero.biz.system.logger

import java.time.LocalDateTime

/**
 * 统一日志事件。
 *
 * 采集插件只负责组装纯数据事件，不持有 `ApplicationCall`、不碰 Jimmer / Ktor 类型；
 * 后台写入协程读不到请求协程上下文，所有用户、租户、路径、时间都必须在事件里快照好。
 */
sealed interface SystemLogEvent {
    data class Login(
        val username: String?,
        val result: Int,
        val userId: Long?,
        val userIp: String,
        val userAgent: String?,
        val tenantId: Long?,
        val logType: Int,
        val traceId: String?,
        val requestMethod: String?,
        val requestUrl: String?,
    ) : SystemLogEvent

    data class Logout(
        val userId: Long?,
        val result: Int,
        val userIp: String,
        val userAgent: String?,
        val tenantId: Long?,
        val traceId: String?,
    ) : SystemLogEvent

    data class Operation(
        val userId: Long,
        val tenantId: Long?,
        val type: String,
        val subType: String,
        val action: String,
        val bizId: Long,
        val requestMethod: String,
        val requestUrl: String,
        val userIp: String,
        val userAgent: String?,
        val operationType: String?,
        val operationTypeDesc: String?,
        val traceId: String?,
    ) : SystemLogEvent

    data class ApiAccess(
        val applicationName: String,
        val beginTime: LocalDateTime,
        val endTime: LocalDateTime,
        val duration: Int,
        val requestMethod: String,
        val requestUrl: String,
        val requestParams: String?,
        val responseBody: String?,
        val operateModule: String,
        val operateName: String,
        val operateType: Int,
        val resultCode: Int,
        val resultMsg: String?,
        val userIp: String,
        val userAgent: String,
        val userId: Long?,
        val tenantId: Long?,
        val traceId: String,
    ) : SystemLogEvent

    data class ApiError(
        val applicationName: String,
        val exception: ApiExceptionInfo,
        val requestMethod: String,
        val requestUrl: String,
        val requestParams: String,
        val userIp: String,
        val userAgent: String,
        val userId: Long?,
        val tenantId: Long?,
        val traceId: String,
    ) : SystemLogEvent
}

/** 异常快照。在 `CallFailed`（suspend 钩子）里解析好，`ResponseSent` 只做投递。 */
data class ApiExceptionInfo(
    val time: LocalDateTime,
    val name: String,
    val message: String,
    val rootMessage: String,
    val stackTrace: String,
    val className: String,
    val fileName: String,
    val methodName: String,
    val lineNumber: Int,
)
