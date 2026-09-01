package site.addzero.biz.system.message

import site.addzero.biz.system.message.generated.constants.MessageConstants.USER_IMPORT_MESSAGE_TYPE


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.message.generated.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.content
import site.addzero.biz.system.user.params
import site.addzero.biz.system.user.title
import site.addzero.biz.system.user.generated.dto.UserImportCompletedNotification
import site.addzero.biz.system.user.generated.service.UserImportCompletionPublisher

/** 将用户导入完成事件写入站内通知。 */
@Single
class UserImportCompletionPublisherImpl(
    private val sqlClient: KSqlClient,
) : UserImportCompletionPublisher {
    override suspend fun publish(notification: UserImportCompletedNotification) {
        withContext(Dispatchers.IO) {
            sqlClient.save(notification.toUserMessage()) {
                setMode(SaveMode.INSERT_ONLY)
            }
        }
    }
}

internal fun UserImportCompletedNotification.toUserMessage(): UserMessage = UserMessage {
    user = SystemUser { id = operatorUserId }
    tenantId = this@toUserMessage.tenantId
    type = USER_IMPORT_MESSAGE_TYPE
    sourceId = null
    urgentStatus = null
    title = this@toUserMessage.title
    content = this@toUserMessage.content
    params = this@toUserMessage.params
    readTime = null
    creatorId = operatorUserId
    updaterId = operatorUserId
}
