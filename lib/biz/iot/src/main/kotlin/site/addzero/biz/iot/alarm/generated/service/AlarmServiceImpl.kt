package site.addzero.biz.iot.alarm.generated.service
import site.addzero.iot.driver.*

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.alarm.generated.entity.by
import site.addzero.biz.iot.alarm.generated.entity.id
import site.addzero.biz.iot.alarm.generated.entity.processStatus
import site.addzero.biz.iot.alarm.generated.enums.IotFaultAlarmProcessStatus
import site.addzero.biz.iot.alarm.generated.service.IotFaultAlarmOperationService
import site.addzero.biz.iot.alarm.generated.service.ProcessRequest
import site.addzero.biz.iot.alarm.generated.service.StatisticsResponse
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import java.time.LocalDateTime

/** 故障告警中无法由元数据安全推导的处理与统计规则。 */
@Single
class AlarmServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : IotFaultAlarmOperationService {
    private val context
        get() = callContextProvider.current

    override suspend fun process(request: ProcessRequest): Boolean = transaction {
        val description = request.processDescription.trim().takeIf(String::isNotEmpty)
            ?: throw ValidationException("处理描述不能为空")
        if (description.length > MAX_PROCESS_DESCRIPTION_LENGTH) {
            throw ValidationException("处理描述长度不能超过 1000 个字符")
        }
        val alarm = findAlarm(request.id)
            ?: throw BusinessException(IOT_FAULT_ALARM_NOT_EXISTS, "IoT 故障告警不存在")
        if (alarm.processStatus == IotFaultAlarmProcessStatus.PROCESSED.name) {
            throw BusinessException(IOT_FAULT_ALARM_PROCESSED, "IoT 故障告警已处理")
        }
        val processedAlarm = IotFaultAlarm {
            id = request.id
            processStatus = IotFaultAlarmProcessStatus.PROCESSED.name
            processDescription = description
            processorId = request.processor?.id ?: context.userId
            processTime = LocalDateTime.now()
            updaterId = context.userId
        }
        sqlClient.save(processedAlarm) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        true
    }

    override suspend fun statistics(): StatisticsResponse = withContext(Dispatchers.IO) {
        StatisticsResponse(
            totalCount = countByStatus(null),
            pendingCount = countByStatus(IotFaultAlarmProcessStatus.PENDING),
            processingCount = countByStatus(IotFaultAlarmProcessStatus.PROCESSING),
            processedCount = countByStatus(IotFaultAlarmProcessStatus.PROCESSED),
        )
    }

    private fun findAlarm(id: Long): IotFaultAlarm? =
        sqlClient.createQuery(IotFaultAlarm::class) {
            where(table.id eq id)
            select(table.fetch(FAULT_ALARM_PROCESS_FETCHER))
        }.execute().firstOrNull()

    private fun countByStatus(status: IotFaultAlarmProcessStatus?): Long = sqlClient.createQuery(IotFaultAlarm::class) {
        status?.let { value -> where(table.processStatus eq value.name) }
        select(count(table))
    }.execute().firstOrNull() ?: 0L
}

private const val IOT_FAULT_ALARM_NOT_EXISTS = 1_052_014_000
private const val IOT_FAULT_ALARM_PROCESSED = 1_052_014_001
private const val MAX_PROCESS_DESCRIPTION_LENGTH = 1000
private val FAULT_ALARM_PROCESS_FETCHER: Fetcher<IotFaultAlarm> = newFetcher(IotFaultAlarm::class).by {
    processStatus()
}
