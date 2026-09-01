package site.addzero.biz.system.oauth2

import site.addzero.biz.system.oauth2.util.buildAuthorizationCodeRedirect
import site.addzero.biz.system.oauth2.util.buildDeniedRedirect
import site.addzero.biz.system.oauth2.util.buildImplicitRedirect
import site.addzero.biz.system.oauth2.generated.service.parseScopes

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.oauth2.generated.dto.OAuth2TokenSnapshot
import java.time.LocalDateTime

class OAuth2RedirectsTest {
    @Test
    fun `appends authorization result without dropping existing URI parts`() {
        assertEquals(
            "https://client.example/callback?source=client&code=code-a&state=state-a#section",
            buildAuthorizationCodeRedirect(
                "https://client.example/callback?source=client#section",
                "code-a",
                "state-a",
            ),
        )
        assertEquals(
            "https://client.example/callback?error=access_denied&error_description=User%20denied%20access&state=state-a",
            buildDeniedRedirect("https://client.example/callback", "code", "state-a"),
        )
    }

    @Test
    fun `puts implicit result into fragment and keeps additional information`() {
        val token = OAuth2TokenSnapshot(
            accessToken = "access-a",
            refreshToken = "refresh-a",
            userId = 7,
            userType = 2,
            clientId = "client-a",
            scopes = listOf("user.read", "user.write"),
            expiresTime = LocalDateTime.parse("2026-07-30T12:00:00"),
            tenantId = 9,
        )

        assertEquals(
            "https://client.example/callback#source=client&access_token=access-a&token_type=bearer&expires_in=60" +
                "&state=state-a&scope=user.read%20user.write&organization=Example",
            buildImplicitRedirect(
                redirectUri = "https://client.example/callback#source=client",
                token = token,
                expiresIn = 60,
                state = "state-a",
                additionalInformation = mapOf("organization" to "Example"),
            ),
        )
    }

    @Test
    fun `splits scopes on arbitrary whitespace`() {
        assertEquals(listOf("user.read", "user.write"), parseScopes(" user.read\n\tuser.write "))
        assertEquals(emptyList<String>(), parseScopes("  "))
    }
}
