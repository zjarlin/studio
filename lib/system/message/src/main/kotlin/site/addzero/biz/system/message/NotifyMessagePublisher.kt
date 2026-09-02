package site.addzero.biz.system.message

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.message.generated.constants.MessageConstants.COMMON_BUSINESS_ERROR_CODE

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.message.generated.entity.*
import site.addzero.biz.system.message.generated.dto.NotifyMessagePublishInput
import site.addzero.biz.system.message.generated.service.firstVisible
import site.addzero.biz.system.message.generated.service.renderNotifyTemplate
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.BusinessException

/** 在调用方当前 JDBC 事务内持久化模板通知。 */
interface NotifyMessagePublisher {
    fun publishInCurrentTransaction(command: NotifyMessagePublishInput): Long
}

/** 基于 Jimmer 的模板通知发布器。 */
@Single
class NotifyMessagePublisherImpl(
    private val sqlClient: KSqlClient,
) : NotifyMessagePublisher {
    override fun publishInCurrentTransaction(command: NotifyMessagePublishInput): Long {
        val templateCode = command.templateCode.optionalTrim()
            ?: throw BusinessException(COMMON_BUSINESS_ERROR_CODE, "消息类型不能为空")
        val template = sqlClient.createQuery(NotifyTemplate::class) {
            where(table.code eq templateCode)
            select(table)
        }.execute().firstOrNull()
            ?: throw BusinessException(COMMON_BUSINESS_ERROR_CODE, "消息模板不存在")
        val params = command.templateParams.mapValues { (_, value) -> value?.toString().orEmpty() }
        val title = command.title.optionalTrim()
            ?: params.firstVisible("title", "subject", "orderTitle", "taskTitle", "alarmContent", "name")
            ?: template.name
            ?: template.code
        val entity = UserMessage {
            user = SystemUser { id = command.userId }
            tenantId = command.tenantId
            type = template.code
            sourceId = command.sourceId
            urgentStatus = params.firstVisible("urgentStatus", "level", "priority")
            this.title = title
            content = renderNotifyTemplate(template.content, command.templateParams)
            this.params = params
            readTime = null
            creatorId = command.actorUserId
            updaterId = command.actorUserId
        }
        val saved = sqlClient.save(entity) {
            setMode(SaveMode.INSERT_ONLY)
        }
        return saved.modifiedEntity.id
    }
}
