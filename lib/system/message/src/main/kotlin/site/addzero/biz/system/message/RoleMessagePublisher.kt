package site.addzero.biz.system.message

import site.addzero.biz.system.message.generated.dto.RoleMessagePublishCommand

/** 在调用方当前 JDBC 事务内向角色成员发布站内消息。 */
interface RoleMessagePublisher {
    fun publishInCurrentTransaction(command: RoleMessagePublishCommand): Int
}
