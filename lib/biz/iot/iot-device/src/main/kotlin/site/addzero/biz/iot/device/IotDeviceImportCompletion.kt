package site.addzero.biz.iot.device
import site.addzero.iot.driver.*



import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.message.generated.entity.*
import site.addzero.biz.iot.device.generated.dto.IotDeviceImportCompletedNotification
import site.addzero.biz.iot.device.generated.service.IotDeviceImportCompletionPublisher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.koin.core.annotation.Single
import site.addzero.biz.system.message.generated.entity.UserMessage
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.AuthorizationException

internal val IotDeviceImportCompletedNotification.title: String
    get() = "设备导入完成"

internal val IotDeviceImportCompletedNotification.content: String
    get() = buildString {
        append("设备导入成功，共处理 ")
        append(importedDeviceCount)
        append(" 台设备")
        if (updateSupport) {
            append("，已允许更新已有设备")
        }
        append("。")
    }

internal val IotDeviceImportCompletedNotification.params: Map<String, String>
    get() = mapOf(
        "importedDeviceCount" to importedDeviceCount.toString(),
        "updateSupport" to updateSupport.toString(),
    )

internal fun iotDeviceImportCompletedNotification(
    operatorUserId: Long?,
    tenantId: Long?,
    importedDeviceCount: Int,
    updateSupport: Boolean,
): IotDeviceImportCompletedNotification = IotDeviceImportCompletedNotification(
    operatorUserId = operatorUserId ?: throw AuthorizationException(),
    tenantId = tenantId,
    importedDeviceCount = importedDeviceCount,
    updateSupport = updateSupport,
)

/** 将设备导入完成通知写入站内消息。 */
@Single
class IotDeviceImportCompletionPublisherImpl(
    private val sqlClient: KSqlClient,
) : IotDeviceImportCompletionPublisher {
    override suspend fun publish(notification: IotDeviceImportCompletedNotification) {
        withContext(Dispatchers.IO) {
            sqlClient.save(notification.toUserMessage()) {
                setMode(SaveMode.INSERT_ONLY)
            }
        }
    }
}

internal fun IotDeviceImportCompletedNotification.toUserMessage(): UserMessage = UserMessage {
    user = SystemUser { id = operatorUserId }
    tenantId = this@toUserMessage.tenantId
    type = DEVICE_IMPORT_MESSAGE_TYPE
    sourceId = null
    urgentStatus = null
    title = this@toUserMessage.title
    content = this@toUserMessage.content
    params = this@toUserMessage.params
    readTime = null
    creatorId = operatorUserId
    updaterId = operatorUserId
}

private const val DEVICE_IMPORT_MESSAGE_TYPE = "notice"
