package site.addzero.security.administration

/** The host must authorize administrator access before invoking this capability. */
interface AdministratorAccountManager {
    val providerId: String
    suspend fun read(): AdministratorAccount
    suspend fun update(change: AdministratorAccountChange): AdministratorAccount
}
