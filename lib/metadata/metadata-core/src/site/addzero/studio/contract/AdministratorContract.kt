package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class AdministratorAccountView(
    val username: String,
    val passwordConfigured: Boolean,
    val providerId: String,
    val editable: Boolean,
    val restartRequired: Boolean,
)

@Serializable
class AdministratorAccountUpdateCommand(val username: String, val password: String? = null)
