package site.addzero.biz.system.message

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Single
import site.addzero.biz.system.message.generated.dto.RoleMessagePublishCommand
import site.addzero.biz.system.message.generated.dto.validate
import site.addzero.biz.system.message.generated.constants.MessageConstants.ENABLED_STATUS
import site.addzero.biz.system.message.generated.entity.UserMessage
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.roles
import site.addzero.biz.system.user.generated.entity.code as systemRoleCode
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.status as systemUserStatus
import site.addzero.biz.system.user.generated.entity.tenantId as systemUserTenantId

/** 解析租户内角色成员并批量持久化消息。 */
@Single
class RoleMessagePublisherImpl(
    private val sqlClient: KSqlClient,
) : RoleMessagePublisher {
    override fun publishInCurrentTransaction(command: RoleMessagePublishCommand): Int {
        command.validate()
        val tenantId = command.tenantId ?: return 0
        val roleCodes = command.roleCodes.map(String::trim).toSet()
        val userIds = findRecipientIds(roleCodes, tenantId)
        if (userIds.isEmpty()) {
            return 0
        }
        val params = command.params.mapValues { (_, value) -> value?.toString().orEmpty() }
        val messages = userIds.map { userId ->
            UserMessage {
                user = SystemUser { id = userId }
                this.tenantId = tenantId
                type = command.type.trim()
                sourceId = command.sourceId
                urgentStatus = command.urgentStatus
                title = command.title.trim()
                content = command.content.trim()
                this.params = params
                readTime = null
                creatorId = command.actorUserId
                updaterId = command.actorUserId
            }
        }
        sqlClient.saveEntities(messages) {
            setMode(SaveMode.INSERT_ONLY)
        }
        return messages.size
    }

    private fun findRecipientIds(roleCodes: Set<String>, tenantId: Long): List<Long> =
        sqlClient.createQuery(SystemUser::class) {
            val role = table.asTableEx().roles
            where(table.systemUserStatus eq ENABLED_STATUS)
            where(table.systemUserTenantId eq tenantId)
            where(role.systemRoleCode valueIn roleCodes)
            select(table.systemUserId)
        }.execute().distinct().sorted()
}
