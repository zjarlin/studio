package site.addzero.starter.security

/** 用户注册命令。 */
data class RegistrationCommand(
    val username: String?,
    val nickname: String?,
    val password: String?,
    val mobile: String?,
)

/** 注册成功后的中性用户身份。 */
data class RegisteredIdentity(
    val userId: Long,
    val userType: Int,
    val tenantId: Long?,
)

/** 由业务模块提供的用户注册能力。 */
interface RegistrationProvider {
    suspend fun register(command: RegistrationCommand): RegisteredIdentity
}

/** 短信登录后的中性用户身份。 */
data class SmsLoginIdentity(
    val userId: Long,
    val userType: Int,
    val tenantId: Long?,
    val permissions: Set<String>,
    val roles: Set<String>,
)

/** 由业务模块提供的短信认证能力。 */
interface SmsAuthenticationProvider {
    suspend fun login(mobile: String?, code: String?, usedIp: String): SmsLoginIdentity

    suspend fun sendCode(mobile: String?, scene: Int?, createIp: String): Boolean

    suspend fun resetPassword(
        mobile: String?,
        code: String?,
        password: String?,
        usedIp: String,
    ): Boolean
}

