package site.addzero.starter.studio.administrator

import at.favre.lib.crypto.bcrypt.BCrypt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.security.administration.AdministratorAccount
import site.addzero.security.administration.AdministratorAccountChange
import site.addzero.security.administration.AdministratorAccountManager
import site.addzero.starter.security.SecurityConfigSpi
import site.addzero.starter.studio.ApplicationConfigurationFiles

internal class ConfigurationAdministratorAccount(
    private val files: ApplicationConfigurationFiles,
    private val config: SecurityConfigSpi,
) : AdministratorAccountManager {
    override val providerId: String = "environment"

    override suspend fun read(): AdministratorAccount = withContext(Dispatchers.IO) {
        val environment = files.read().environments.single { it.active }
        val entries = environment.configuration.associateBy { it.path }
        AdministratorAccount(
            username = entries["app.admin.username"]?.value ?: config.adminUsername,
            passwordConfigured = entries["app.admin.passwordHash"]?.configured == true,
            providerId = providerId,
            editable = environment.editable,
            restartRequired = true,
        )
    }

    override suspend fun update(change: AdministratorAccountChange): AdministratorAccount {
        withContext(Dispatchers.IO) {
            val environment = files.read().environments.single { it.active }
            require(environment.editable) { "当前运行方式没有可写的应用配置目录" }
            val hash = change.password?.let { BCrypt.withDefaults().hashToString(12, it.toCharArray()) }
            files.updateAdministrator(environment.id, change.username, hash)
        }
        return read()
    }
}
