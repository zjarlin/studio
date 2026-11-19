package site.addzero.security.administration

/** 管理员账户设置；从不包含密码或其哈希。 */
data class AdministratorAccount(
    val username: String,
    val passwordConfigured: Boolean,
    val providerId: String,
    val editable: Boolean = true,
    val restartRequired: Boolean = false,
)

/** 密码缺省或为空时保留现有凭据。 */
class AdministratorAccountChange(username: String, password: String? = null) {
    val username: String = username.trim()
    val password: String? = password?.takeIf(String::isNotEmpty)

    init {
        require(this.username.length in 1..30 && this.username.none { it.isWhitespace() || it.isISOControl() }) {
            "管理员用户名须为 1 至 30 个非空白字符"
        }
        require(this.password == null || this.password.encodeToByteArray().size in 6..72) {
            "管理员密码须为 6 至 72 个 UTF-8 字节"
        }
    }
}
