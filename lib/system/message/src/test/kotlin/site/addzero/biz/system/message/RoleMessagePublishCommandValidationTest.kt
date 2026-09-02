package site.addzero.biz.system.message

import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.message.generated.dto.RoleMessagePublishCommand
import site.addzero.biz.system.message.generated.dto.validate
import site.addzero.platform.core.ValidationException

class RoleMessagePublishCommandValidationTest {
    @Test
    fun `generated validation rejects blank role and message fields`() {
        val command = RoleMessagePublishCommand(
            roleCodes = listOf(" "),
            type = " ",
            sourceId = null,
            title = " ",
            content = " ",
            params = emptyMap(),
            urgentStatus = null,
            actorUserId = null,
            tenantId = null,
        )

        val error = assertThrows(ValidationException::class.java, command::validate)

        assertTrue(error.message.orEmpty().contains("角色编码不能为空"))
        assertTrue(error.message.orEmpty().contains("消息类型不能为空"))
        assertTrue(error.message.orEmpty().contains("消息标题不能为空"))
        assertTrue(error.message.orEmpty().contains("消息内容不能为空"))
    }
}
