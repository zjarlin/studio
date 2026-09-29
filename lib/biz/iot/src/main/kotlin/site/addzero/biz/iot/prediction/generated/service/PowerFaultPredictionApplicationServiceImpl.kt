package site.addzero.biz.iot.prediction.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.prediction.*

import site.addzero.biz.iot.prediction.generated.dto.PowerFaultPredictionProcessInput
import site.addzero.biz.iot.prediction.generated.dto.validate
import site.addzero.biz.iot.prediction.generated.entity.*
import site.addzero.biz.iot.prediction.generated.service.PowerFaultPredictionApplicationService
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.Transaction
import java.time.LocalDateTime

/** 故障预警应用服务实现。 */
@Single
class PowerFaultPredictionApplicationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : PowerFaultPredictionApplicationService {
    private val context
        get() = callContextProvider.current

    override suspend fun startProcessing(id: Long): Boolean = transaction {
        val prediction = findPrediction(id, POWER_FAULT_PREDICTION_STATUS_FETCHER)
            ?: throw BusinessException(POWER_FAULT_PREDICTION_NOT_FOUND, "故障预警不存在")
        requirePowerFaultPredictionStart(prediction.processStatus)
        val userId = context.userId ?: throw AuthorizationException("未获取到当前登录用户")
        val update = PowerFaultPrediction {
            this.id = id
            processStatus = POWER_FAULT_PREDICTION_PROCESSING
            processor = SystemUser { this.id = userId }
            updaterId = userId
        }
        sqlClient.save(update, SaveMode.UPDATE_ONLY)
        true
    }

    override suspend fun process(
        id: Long,
        request: PowerFaultPredictionProcessInput,
    ): Boolean = transaction {
        val description = request.validate().processDescription.trim()
        val prediction = findPrediction(id, POWER_FAULT_PREDICTION_STATUS_FETCHER)
            ?: throw BusinessException(POWER_FAULT_PREDICTION_NOT_FOUND, "故障预警不存在")
        requirePowerFaultPredictionCompletion(prediction.processStatus)
        val userId = context.userId ?: throw AuthorizationException("未获取到当前登录用户")
        val update = PowerFaultPrediction {
            this.id = id
            processStatus = POWER_FAULT_PREDICTION_PROCESSED
            processDescription = description
            processor = SystemUser { this.id = userId }
            processTime = LocalDateTime.now()
            updaterId = userId
        }
        sqlClient.save(update, SaveMode.UPDATE_ONLY)
        true
    }

    private fun findPrediction(
        id: Long,
        fetcher: Fetcher<PowerFaultPrediction>,
    ): PowerFaultPrediction? = sqlClient.createQuery(PowerFaultPrediction::class) {
        where(table.id eq id)
        context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
        select(table.fetch(fetcher))
    }.execute().firstOrNull()
}

private const val POWER_FAULT_PREDICTION_NOT_FOUND = 1_052_015_000
private val POWER_FAULT_PREDICTION_STATUS_FETCHER: Fetcher<PowerFaultPrediction> =
    newFetcher(PowerFaultPrediction::class).by {
        processStatus()
    }
