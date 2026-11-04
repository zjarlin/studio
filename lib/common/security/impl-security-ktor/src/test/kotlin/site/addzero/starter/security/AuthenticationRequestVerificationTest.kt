package site.addzero.starter.security

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class AuthenticationRequestVerificationTest {
    @Test
    fun `未注入校验器时认证请求直接通过`() {
        AuthenticationRequestVerification(emptyList()).verify(null)
    }

    @Test
    fun `按注入顺序执行所有校验器`() {
        val invocations = mutableListOf<String>()
        val verification = AuthenticationRequestVerification(
            listOf(
                AuthenticationRequestVerifier { invocations += "first:$it" },
                AuthenticationRequestVerifier { invocations += "second:$it" },
            ),
        )

        verification.verify("verified-token")

        assertEquals(listOf("first:verified-token", "second:verified-token"), invocations)
    }
}
