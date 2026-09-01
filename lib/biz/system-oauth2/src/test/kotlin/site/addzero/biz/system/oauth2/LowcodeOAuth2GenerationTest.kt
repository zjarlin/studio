package site.addzero.biz.system.oauth2

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeOAuth2GenerationTest {
    @Test
    fun `generates client CRUD from model`() {
        val client = runtimeModelContract("oauth2Client")

        assertEquals("/system/oauth2-client", client.path)
        assertTrue("CREATE" in client.enabledOperations)
        assertTrue("UPDATE" in client.enabledOperations)
        assertTrue("DELETE" in client.enabledOperations)
        assertTrue("PAGE" in client.enabledOperations)
        assertTrue(client.queryFields.any { field -> field.parameterName == "clientId" })
        assertTrue(client.queryFields.any { field -> field.parameterName == "name" && field.operator == "LIKE" })
        assertEquals("OAuth2 客户端。", client.modelDescription)
        assertEquals(
            "客户端编号。",
            client.properties.single { property -> property.name == "clientId" }.description,
        )

        val accessToken = runtimeModelContract("oauth2AccessToken")
        assertEquals("/system/oauth2-token", accessToken.path)
        assertTrue(accessToken.enabledOperations.isEmpty())
        assertEquals("OAuth2 访问令牌。", accessToken.modelDescription)
        assertEquals(
            "访问令牌值。",
            accessToken.properties.single { property -> property.name == "accessToken" }.description,
        )
    }
}
