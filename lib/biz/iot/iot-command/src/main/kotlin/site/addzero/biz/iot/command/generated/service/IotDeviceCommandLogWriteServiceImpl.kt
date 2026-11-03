package site.addzero.biz.iot.command.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.command.*




import site.addzero.biz.iot.thing.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import site.addzero.biz.iot.command.generated.entity.*
import site.addzero.biz.iot.command.generated.dto.IotDeviceCommandLogInput
import site.addzero.biz.iot.command.generated.service.IotDeviceCommandLogWriteService
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.thing.generated.entity.IotThingModel
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.Transaction

/** 设备命令日志写入服务。 */
@Single
class IotDeviceCommandLogWriteServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : IotDeviceCommandLogWriteService {
    override suspend fun save(command: IotDeviceCommandLogInput): IotDeviceCommandLog =
        transaction {
            val context = callContextProvider.current
            val log = IotDeviceCommandLog {
                device = IotDevice { id = command.deviceId }
                thingModel = command.thingModelId?.let { thingModelId -> IotThingModel { id = thingModelId } }
                protocolType = command.protocolType
                requestParams = command.requestParams
                success = command.success
                responseResult = command.responseResult
                errorMessage = command.errorMessage
                tenantId = context.visitTenantId
                creatorId = context.userId
                updaterId = context.userId
            }
            sqlClient.save(log) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
        }
}
