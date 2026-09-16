package site.addzero.starter.studio

import at.favre.lib.crypto.bcrypt.BCrypt
import io.ktor.server.config.MapApplicationConfig
import kotlinx.coroutines.runBlocking
import net.mamoe.yamlkt.Yaml
import site.addzero.security.administration.AdministratorAccountChange
import site.addzero.starter.security.ApplicationConfigSecurityConfigSpi
import site.addzero.starter.security.EnvironmentUserAuthenticator
import site.addzero.starter.studio.administrator.ConfigurationAdministratorAccount
import site.addzero.studio.runtime.StudioHostApplication
import site.addzero.studio.runtime.StudioHostApplicationUpdate
import java.nio.file.Files
import kotlin.io.path.createDirectories
import kotlin.io.path.readText
import kotlin.io.path.writeText
import kotlin.test.*

class ConfigurationAdministratorAccountTest {
    @Test
    fun `password is hashed once and empty update retains the stored hash`(): Unit = runBlocking {
        val root = Files.createTempDirectory("administrator-config")
        try {
            val directory = root.resolve("apps/example/src/main/resources/config/dev").createDirectories()
            val file = directory.resolve("application.yaml")
            file.writeText("app:\n  name: Example\n")
            val files = ApplicationConfigurationFiles.locate("example", StudioHostApplication("dev", "LOCAL", emptyList()), root)
            val manager = ConfigurationAdministratorAccount(files, ApplicationConfigSecurityConfigSpi(MapApplicationConfig()))
            val account = manager.update(AdministratorAccountChange("operator", " padded-secret "))
            assertEquals("operator", account.username)
            assertTrue(account.passwordConfigured)
            assertTrue(account.restartRequired)
            assertFalse(file.readText().contains("padded-secret"))
            val app = Yaml.Default.decodeMapFromString(file.readText())["app"] as Map<*, *>
            val admin = app["admin"] as Map<*, *>
            val hash = admin["passwordHash"].toString().substringAfter(':')
            assertTrue(BCrypt.verifyer().verify(" padded-secret ".toCharArray(), hash).verified)
            val authentication = EnvironmentUserAuthenticator(ApplicationConfigSecurityConfigSpi(MapApplicationConfig(
                "app.admin.username" to account.username,
                "app.admin.passwordHash" to hash,
            )))
            assertNotNull(authentication.authenticate("operator", " padded-secret "))
            assertNull(authentication.authenticate("operator", "wrong-password"))
            manager.update(AdministratorAccountChange("renamed", ""))
            assertTrue(file.readText().contains(hash))
            assertEquals("renamed", manager.read().username)
            assertTrue(files.read().environments.single().configuration.filter { it.sensitive }.all { it.value == null })
            assertFailsWith<IllegalArgumentException> {
                files.update(StudioHostApplicationUpdate("dev", mapOf("app.admin.username" to "bypass")))
            }
        } finally { root.toFile().deleteRecursively() }
    }

    @Test
    fun `packaged host without source remains read only`(): Unit = runBlocking {
        val root = Files.createTempDirectory("administrator-read-only")
        try {
            val config = ApplicationConfigStudioHostConfig(MapApplicationConfig("app.profile.active" to "dev"))
            val files = ApplicationConfigurationFiles.locate("example", config.hostApplication, root)
            val manager = ConfigurationAdministratorAccount(files, ApplicationConfigSecurityConfigSpi(MapApplicationConfig()))
            assertFalse(manager.read().editable)
            assertFailsWith<IllegalArgumentException> { manager.update(AdministratorAccountChange("operator", "secret12")) }
        } finally { root.toFile().deleteRecursively() }
    }
}
