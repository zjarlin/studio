package site.addzero.biz.system.user

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException

class UserRegistrationValidationTest {
    @Test
    fun `normalizes valid registration fields`() {
        val normalized = UserRegistrationCommand(
            username = " user2026 ",
            nickname = " 新用户 ",
            password = " secret ",
            mobile = " ",
        ).normalized()

        assertEquals("user2026", normalized.username)
        assertEquals("新用户", normalized.nickname)
        assertEquals("secret", normalized.password)
        assertNull(normalized.mobile)
    }

    @Test
    fun `rejects invalid registration fields`() {
        assertValidationError("用户账号由 4-30 位数字、字母组成") {
            validCommand(username = "用户")
        }
        assertValidationError("用户昵称不能为空") {
            validCommand(nickname = " ")
        }
        assertValidationError("密码长度为 4-16 位") {
            validCommand(password = "123")
        }
        assertValidationError("手机号格式不正确") {
            validCommand(mobile = "12345678901")
        }
    }

    private fun assertValidationError(
        message: String,
        command: () -> UserRegistrationCommand,
    ) {
        val error = assertThrows(ValidationException::class.java) { command().normalized() }
        assertEquals(message, error.message)
    }

    private fun validCommand(
        username: String = "user2026",
        nickname: String = "新用户",
        password: String = "secret",
        mobile: String? = "13800138000",
    ): UserRegistrationCommand = UserRegistrationCommand(username, nickname, password, mobile)
}
