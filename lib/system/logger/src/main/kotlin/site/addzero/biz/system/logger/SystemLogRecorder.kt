package site.addzero.biz.system.logger

import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.koin.core.annotation.Single
import site.addzero.biz.system.logger.generated.constants.LoggerConstants.INITIAL_PROCESS_STATUS
import site.addzero.biz.system.logger.generated.dto.OperateLogExtra
import site.addzero.biz.system.logger.generated.entity.ApiAccessLog
import site.addzero.biz.system.logger.generated.entity.ApiErrorLog
import site.addzero.biz.system.logger.generated.entity.LoginLog
import site.addzero.biz.system.logger.generated.entity.OperateLog
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import site.addzero.platform.web.platformObjectMapper

/**
 * 四张日志表的统一写入端。
 *
 * 库表、CRUD 与查询由低代码脚手架生成，但跨切面的「采集」逻辑原本缺失；采集插件
 * 只负责组装 [SystemLogEvent] 并投递到 [SystemLogCollector]，由此类把事件映射成
 * Jimmer Draft 落库。所有写入都用 `SaveMode.INSERT_ONLY`，避免误触更新与额外 SELECT。
 *
 * `id` 显式取雪花号（与库表序列并存，但保证入库值确定）；`createTime` 由
 * `BaseCreateTimeDraftInterceptor` 填充，`deleted` 由 `BaseDeleted.@Default("0")` 填充。
 *
 * 注：生成实体经 V1004 继承重构后已无 `userType` 字段，不再写入该列。
 */
@Single
class SystemLogRecorder(
    private val sqlClient: KSqlClient,
    private val dataSource: HikariDataSource,
) {
    private val idGenerator = SnowflakeIdGenerator()
    private val objectMapper = platformObjectMapper()

    /** 事件分派。调用方已做逐条异常隔离，这里不再吞异常。 */
    suspend fun write(event: SystemLogEvent) {
        when (event) {
            is SystemLogEvent.Login -> recordLogin(
                username = event.username,
                result = event.result,
                userId = event.userId,
                userIp = event.userIp,
                userAgent = event.userAgent,
                tenantId = event.tenantId,
                logType = event.logType,
                traceId = event.traceId,
                requestMethod = event.requestMethod,
                requestUrl = event.requestUrl,
            )
            is SystemLogEvent.Logout -> recordLogout(
                userId = event.userId,
                result = event.result,
                userIp = event.userIp,
                userAgent = event.userAgent,
                tenantId = event.tenantId,
                traceId = event.traceId,
            )
            is SystemLogEvent.Operation -> recordOperation(
                userId = event.userId,
                tenantId = event.tenantId,
                type = event.type,
                subType = event.subType,
                action = event.action,
                bizId = event.bizId,
                requestMethod = event.requestMethod,
                requestUrl = event.requestUrl,
                userIp = event.userIp,
                userAgent = event.userAgent,
                operationType = event.operationType,
                operationTypeDesc = event.operationTypeDesc,
                traceId = event.traceId,
            )
            is SystemLogEvent.ApiAccess -> saveApiAccess(event)
            is SystemLogEvent.ApiError -> saveApiError(event)
        }
    }

    suspend fun recordLogin(
        username: String?,
        result: Int,
        userId: Long?,
        userIp: String,
        userAgent: String?,
        tenantId: Long? = null,
        logType: Int = LOGIN_TYPE_PASSWORD,
        traceId: String? = null,
        requestMethod: String? = null,
        requestUrl: String? = null,
    ) {
        // 登录瞬间 principal 尚未签发，上下文里拿不到租户；按账号（用户名或手机号）反查用户的真实租户，
        // 否则 tenant_id 为 NULL 会被 page 查询的租户过滤条件隐藏，导致登录日志写完却看不到。
        // 反查失败则降级为 NULL，绝不因租户解析异常而丢失登录记录本身。
        val resolvedTenantId = tenantId ?: username?.let {
            try {
                resolveTenantByAccount(it)
            } catch (_: Throwable) {
                null
            }
        }
        sqlClient.save(
            LoginLog {
                this.id = idGenerator.generate(null)
                this.logType = logType
                this.result = result
                this.username = username
                this.userId = userId
                this.userIp = userIp
                this.userAgent = userAgent
                this.tenantId = resolvedTenantId
                this.traceId = traceId
                this.requestMethod = requestMethod
                this.requestUrl = requestUrl
            },
            SaveMode.INSERT_ONLY,
        )
    }

    /**
     * 记录退出日志。退出时用户已登录，[userId] 来自调用上下文；账号名与租户按 userId 反查
     * system_users 回填（与登录时按账号反查对称），保证退出行既入库又和查看日志的管理员同租户、页面可显示。
     */
    suspend fun recordLogout(
        userId: Long?,
        result: Int,
        userIp: String,
        userAgent: String?,
        tenantId: Long? = null,
        traceId: String? = null,
    ) {
        val (resolvedUsername, resolvedTenantId) = if (userId != null) {
            resolveUserById(userId)
        } else {
            null to null
        }
        sqlClient.save(
            LoginLog {
                this.id = idGenerator.generate(null)
                this.logType = LOGOUT_LOG_TYPE
                this.result = result
                this.username = resolvedUsername
                this.userId = userId
                this.userIp = userIp
                this.userAgent = userAgent
                this.tenantId = tenantId ?: resolvedTenantId
                this.traceId = traceId
            },
            SaveMode.INSERT_ONLY,
        )
    }

    /**
     * 登录瞬间 principal 尚未签发，上下文里拿不到租户；直接走原生 JDBC 按账号
     * （用户名或手机号）反查 system_users 的真实租户回填，否则 tenant_id 为 NULL 会被 page 查询的
     * 租户过滤条件隐藏，导致登录日志写完却看不到。复用平台数据源，不依赖跨模块生成的 Jimmer `Table` 属性。
     */
    private suspend fun resolveTenantByAccount(account: String): Long? = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.prepareStatement(
                "SELECT tenant_id FROM system_users WHERE username = ? OR mobile = ? LIMIT 1",
            ).use { statement ->
                statement.setString(1, account)
                statement.setString(2, account)
                statement.executeQuery().use { rs ->
                    if (rs.next()) rs.getObject("tenant_id")?.let { (it as Number).toLong() } else null
                }
            }
        }
    }

    /**
     * 退出时 principal 已存在，[site.addzero.platform.core.CallContext.userId] 可用；按 userId 反查
     * system_users 拿到账号名与租户，供退出日志回填。复用平台数据源，不依赖跨模块生成的 Jimmer `Table` 属性。
     */
    private suspend fun resolveUserById(id: Long): Pair<String?, Long?> = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.prepareStatement(
                "SELECT username, tenant_id FROM system_users WHERE id = ? LIMIT 1",
            ).use { statement ->
                statement.setLong(1, id)
                statement.executeQuery().use { rs ->
                    if (rs.next()) {
                        rs.getString("username") to rs.getObject("tenant_id")?.let { (it as Number).toLong() }
                    } else {
                        null to null
                    }
                }
            }
        }
    }

    suspend fun recordOperation(
        userId: Long,
        tenantId: Long?,
        type: String,
        subType: String,
        action: String,
        bizId: Long,
        requestMethod: String,
        requestUrl: String,
        userIp: String,
        userAgent: String?,
        operationType: String? = null,
        operationTypeDesc: String? = null,
        traceId: String? = null,
    ) {
        // extra 同时携带英文类型（LoggerPageQueries.toPageRow 定位操作人与操作时间）与
        // infra_operate_type 字典中文说明（页面「操作类型」列），二者各司其职互不覆盖。
        val extra = operationType?.let { opType ->
            runCatching {
                objectMapper.writeValueAsString(
                    OperateLogExtra(operationType = opType, operationTypeDesc = operationTypeDesc),
                )
            }.getOrNull()
        }
        sqlClient.save(
            OperateLog {
                this.id = idGenerator.generate(null)
                this.userId = userId
                this.tenantId = tenantId
                this.type = type
                this.subType = subType
                this.action = action
                this.bizId = bizId
                this.requestMethod = requestMethod
                this.requestUrl = requestUrl
                this.userIp = userIp
                this.userAgent = userAgent
                this.extra = extra
                this.traceId = traceId
            },
            SaveMode.INSERT_ONLY,
        )
    }

    /** API 访问日志。所有 NOT NULL 列都显式赋值，`user` 关联只写 id（FAKE 外键）。 */
    private suspend fun saveApiAccess(event: SystemLogEvent.ApiAccess) {
        sqlClient.save(
            ApiAccessLog {
                this.id = idGenerator.generate(null)
                this.applicationName = event.applicationName
                this.beginTime = event.beginTime
                this.endTime = event.endTime
                this.duration = event.duration
                this.requestMethod = event.requestMethod
                this.requestUrl = event.requestUrl
                this.requestParams = event.requestParams
                this.responseBody = event.responseBody
                this.operateModule = event.operateModule
                this.operateName = event.operateName
                this.operateType = event.operateType
                this.resultCode = event.resultCode
                this.resultMsg = event.resultMsg
                this.userIp = event.userIp
                this.userAgent = event.userAgent
                this.userId = event.userId
                this.tenantId = event.tenantId
                this.traceId = event.traceId
                // 名称来自低代码契约/业务 SPI 内存索引，操作类型按 HTTP 方法推导，见 resolveApiOperateMetadata。
            },
            SaveMode.INSERT_ONLY,
        )
    }

    /** API 错误日志。`requestParams` 与异常类字段均为 NOT NULL，必须给非空兜底。 */
    private suspend fun saveApiError(event: SystemLogEvent.ApiError) {
        val exception = event.exception
        sqlClient.save(
            ApiErrorLog {
                this.id = idGenerator.generate(null)
                this.applicationName = event.applicationName
                this.requestMethod = event.requestMethod
                this.requestUrl = event.requestUrl
                this.requestParams = event.requestParams
                this.userIp = event.userIp
                this.userAgent = event.userAgent
                this.userId = event.userId
                this.tenantId = event.tenantId
                this.traceId = event.traceId
                this.exceptionTime = exception.time
                this.exceptionName = exception.name
                this.exceptionMessage = exception.message
                this.exceptionRootCauseMessage = exception.rootMessage
                this.exceptionStackTrace = exception.stackTrace
                this.exceptionClassName = exception.className
                this.exceptionFileName = exception.fileName
                this.exceptionMethodName = exception.methodName
                this.exceptionLineNumber = exception.lineNumber
                this.processStatus = INITIAL_PROCESS_STATUS
                // processTime / processUser 留空，等页面「标记已处理」再写。
            },
            SaveMode.INSERT_ONLY,
        )
    }

    companion object {
        /** 账号登录（对应 system_login_type 字典 100） */
        const val LOGIN_TYPE_PASSWORD: Int = 100
        /** 短信登录（对应 system_login_type 字典 103） */
        const val LOGIN_TYPE_SMS: Int = 103
        /** 主动登出（对应 system_login_type 字典 200） */
        const val LOGOUT_LOG_TYPE: Int = 200
        const val LOGIN_SUCCESS: Int = 0
        const val LOGIN_FAILURE: Int = 1
    }
}
