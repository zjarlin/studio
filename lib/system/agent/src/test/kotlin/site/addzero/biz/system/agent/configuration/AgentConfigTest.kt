package site.addzero.biz.system.agent.configuration

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.response.configuration.ApplicationConfigAgentConfigSpi
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.starter.database.DatabaseConfigSpi

class AgentConfigTest {
    @Test
    fun `代理认证默认开启且不跟随平台权限开关`() {
        val defaultConfig = agentConfig(MapApplicationConfig())
        val legacySecurityConfig = agentConfig(
            MapApplicationConfig("app.security.tokenValidation" to "false"),
        )

        assertTrue(defaultConfig.authenticationRequired)
        assertTrue(legacySecurityConfig.authenticationRequired)
    }

    @Test
    fun `代理认证可由独立配置关闭`() {
        val config = agentConfig(
            MapApplicationConfig("app.agent.authenticationRequired" to "false"),
        )

        assertFalse(config.authenticationRequired)
    }

    private fun agentConfig(config: MapApplicationConfig): ApplicationConfigAgentConfigSpi =
        ApplicationConfigAgentConfigSpi(config, DisabledDatabaseConfig)
}

private object DisabledDatabaseConfig : DatabaseConfigSpi {
    override val configurationPath: String = "app.database"
    override val database: DatabaseConfig? = null
}
