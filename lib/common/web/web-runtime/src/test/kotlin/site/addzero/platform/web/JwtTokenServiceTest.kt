package site.addzero.platform.web

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.LoginPrincipal
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class JwtTokenServiceTest {
    private val issuedAt = Instant.parse("2026-08-13T08:00:00Z")
    private val settings = JwtSettings(
        secret = "test-secret-must-have-at-least-32-characters",
        accessTokenSeconds = 60,
        refreshTokenSeconds = 120,
    )
    private val principal = LoginPrincipal(
        userId = 42,
        userType = 2,
        tenantId = 7,
        permissions = setOf("GET:/system/user/**"),
        roles = setOf("admin"),
    )

    @Test
    fun `access and refresh tokens keep their claims and types isolated`() {
        val service = serviceAt(issuedAt)
        val tokens = service.issue(principal)

        assertEquals(principal, service.verifyAccessToken(tokens.accessToken))
        assertEquals(principal, service.verifyRefreshToken(tokens.refreshToken))
        assertThrows(AuthenticationException::class.java) {
            service.verifyAccessToken(tokens.refreshToken)
        }
        assertThrows(AuthenticationException::class.java) {
            service.verifyRefreshToken(tokens.accessToken)
        }
    }

    @Test
    fun `expired or tampered tokens are rejected`() {
        val tokens = serviceAt(issuedAt).issue(principal)
        val expiredVerifier = serviceAt(issuedAt.plusSeconds(settings.refreshTokenSeconds + 1))
        val tokenParts = tokens.accessToken.split('.')
        val signature = tokenParts.last()
        val replacement = if (signature.first() == 'a') 'b' else 'a'
        val tamperedToken = (tokenParts.dropLast(1) + (replacement + signature.drop(1))).joinToString(".")

        assertThrows(AuthenticationException::class.java) {
            expiredVerifier.verifyAccessToken(tokens.accessToken)
        }
        assertThrows(AuthenticationException::class.java) {
            expiredVerifier.verifyRefreshToken(tokens.refreshToken)
        }
        assertThrows(AuthenticationException::class.java) {
            serviceAt(issuedAt).verifyAccessToken(tamperedToken)
        }
    }

    @Test
    fun `revoking access token invalidates its access and refresh session`() {
        val service = serviceAt(issuedAt)
        val tokens = service.issue(principal)

        service.revokeAccessToken(tokens.accessToken)

        assertThrows(AuthenticationException::class.java) {
            service.verifyAccessToken(tokens.accessToken)
        }
        assertThrows(AuthenticationException::class.java) {
            service.verifyRefreshToken(tokens.refreshToken)
        }
    }

    private fun serviceAt(instant: Instant): JwtTokenService {
        return JwtTokenService(settings, Clock.fixed(instant, ZoneOffset.UTC))
    }
}
