package site.addzero.starter.security

import org.koin.core.annotation.Single

/** 认证请求的可选二次校验器。 */
fun interface AuthenticationRequestVerifier {
    fun verify(verification: String?)
}

/** 按注入顺序执行宿主提供的认证请求校验器。 */
@Single
class AuthenticationRequestVerification(
    private val verifiers: List<AuthenticationRequestVerifier>,
) {
    fun verify(verification: String?) {
        verifiers.forEach { verifier -> verifier.verify(verification) }
    }
}
