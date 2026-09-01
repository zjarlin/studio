package site.addzero.biz.system.logger

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.logger.generated.constants.LoggerConstants.API_ERROR_LOG_NOT_FOUND
import site.addzero.biz.system.logger.generated.constants.LoggerConstants.API_ERROR_LOG_PROCESSED
import site.addzero.biz.system.logger.generated.constants.LoggerConstants.INITIAL_PROCESS_STATUS
import site.addzero.biz.system.logger.generated.entity.*
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.Transaction
import java.time.LocalDateTime

interface ApiErrorLogCommands {
    suspend fun updateProcessStatus(id: Long, processStatus: Int)
}

@Single
class ApiErrorLogCommandsImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : ApiErrorLogCommands {
    override suspend fun updateProcessStatus(id: Long, processStatus: Int) {
        val context = callContextProvider.current
        transaction {
            val current = sqlClient.createQuery(ApiErrorLog::class) {
                where(table.id eq id)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table)
            }.execute().firstOrNull()
                ?: throw BusinessException(API_ERROR_LOG_NOT_FOUND, "API 错误日志不存在")
            if (current.processStatus != INITIAL_PROCESS_STATUS) {
                throw BusinessException(API_ERROR_LOG_PROCESSED, "API 错误日志已处理")
            }
            val now = LocalDateTime.now()
            val processUser = context.userId?.let { userId -> SystemUser { this.id = userId } }
            sqlClient.save(
                ApiErrorLog {
                    this.id = id
                    this.processStatus = processStatus
                    processTime = now
                    this.processUser = processUser
                    updater = processUser
                    updateTime = now
                },
            ) {
                setMode(SaveMode.UPDATE_ONLY)
            }
        }
    }
}
