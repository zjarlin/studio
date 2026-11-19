package site.addzero.security.administration

/** 调用此能力前，宿主必须先完成管理员权限授权。 */
interface AdministratorAccountManager {
    val providerId: String
    suspend fun read(): AdministratorAccount
    suspend fun update(change: AdministratorAccountChange): AdministratorAccount
}
