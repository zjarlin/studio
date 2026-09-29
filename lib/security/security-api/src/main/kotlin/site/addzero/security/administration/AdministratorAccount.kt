package site.addzero.security.administration

/** Administrative account settings; never contains a password or its hash. */
data class AdministratorAccount(
    val username: String,
    val passwordConfigured: Boolean,
    val providerId: String,
    val editable: Boolean = true,
    val restartRequired: Boolean = false,
)

/** An absent or empty password preserves the existing credential. */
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
