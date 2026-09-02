package site.addzero.biz.system.user

import at.favre.lib.crypto.bcrypt.BCrypt
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.service.PasswordHasher

@Single
class BCryptPasswordHasher : PasswordHasher {
    override fun hash(rawPassword: String): String =
        BCrypt.withDefaults().hashToString(BCRYPT_COST, rawPassword.toCharArray())

    override fun matches(rawPassword: String, encodedPassword: String?): Boolean {
        if (encodedPassword.isNullOrBlank()) {
            return false
        }
        return BCrypt.verifyer().verify(rawPassword.toCharArray(), encodedPassword).verified
    }
}

private const val BCRYPT_COST = 12
