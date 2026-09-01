package site.addzero.platform.web

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jose.crypto.MACVerifier
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import org.koin.core.annotation.Single
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.LoginPrincipal
import java.nio.charset.StandardCharsets
import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Date
import java.util.UUID

data class JwtSettings(
    val secret: String,
    val issuer: String = "application",
    val audience: String = "admin",
    val accessTokenSeconds: Long = 86_400,
    val refreshTokenSeconds: Long = 2_592_000,
) {
    init {
        require(secret.length >= 32) { "JWT_SECRET 至少需要 32 个字符" }
    }
}

data class IssuedTokens(
    val accessToken: String,
    val refreshToken: String,
    val expiresTime: LocalDateTime,
)

@Single
class JwtTokenService(
    private val settings: JwtSettings,
    private val clock: Clock = Clock.systemUTC(),
) {
    private val secret = settings.secret.toByteArray(StandardCharsets.UTF_8)
    private val signer = MACSigner(secret)
    private val verifier = MACVerifier(secret)

    fun issue(principal: LoginPrincipal): IssuedTokens {
        val now = clock.instant()
        val accessExpiresAt = now.plusSeconds(settings.accessTokenSeconds)
        val refreshExpiresAt = now.plusSeconds(settings.refreshTokenSeconds)
        val accessToken = createToken(principal, TOKEN_TYPE_ACCESS, now, accessExpiresAt)
        val refreshToken = createToken(principal, TOKEN_TYPE_REFRESH, now, refreshExpiresAt)
        return IssuedTokens(
            accessToken = accessToken,
            refreshToken = refreshToken,
            expiresTime = LocalDateTime.ofInstant(accessExpiresAt, ZoneId.systemDefault()),
        )
    }

    fun verifyRefreshToken(token: String): LoginPrincipal {
        return verifyToken(token, TOKEN_TYPE_REFRESH, "刷新令牌无效")
    }

    fun verifyAccessToken(token: String): LoginPrincipal {
        return verifyToken(token, TOKEN_TYPE_ACCESS, "访问令牌无效")
    }

    private fun createToken(
        principal: LoginPrincipal,
        tokenType: String,
        issuedAt: Instant,
        expiresAt: Instant,
    ): String {
        val claims = JWTClaimsSet.Builder()
            .jwtID(UUID.randomUUID().toString())
            .issuer(settings.issuer)
            .audience(settings.audience)
            .issueTime(Date.from(issuedAt))
            .expirationTime(Date.from(expiresAt))
            .claim(CLAIM_TOKEN_TYPE, tokenType)
            .claim(CLAIM_USER_ID, principal.userId)
            .claim(CLAIM_USER_TYPE, principal.userType)
            .claim(CLAIM_PERMISSIONS, principal.permissions.toList())
            .claim(CLAIM_ROLES, principal.roles.toList())
            .apply { principal.tenantId?.let { tenantId -> claim(CLAIM_TENANT_ID, tenantId) } }
            .build()
        return SignedJWT(JWSHeader.Builder(JWSAlgorithm.HS256).build(), claims)
            .apply { sign(signer) }
            .serialize()
    }

    private fun verifyToken(token: String, expectedType: String, invalidMessage: String): LoginPrincipal {
        return runCatching {
            val jwt = SignedJWT.parse(token)
            require(jwt.header.algorithm == JWSAlgorithm.HS256) { invalidMessage }
            require(jwt.verify(verifier)) { invalidMessage }
            val claims = jwt.jwtClaimsSet
            require(claims.issuer == settings.issuer) { invalidMessage }
            require(settings.audience in claims.audience) { invalidMessage }
            require(claims.expirationTime?.toInstant()?.isAfter(clock.instant()) == true) { invalidMessage }
            require(claims.getStringClaim(CLAIM_TOKEN_TYPE) == expectedType) {
                if (expectedType == TOKEN_TYPE_REFRESH) "刷新令牌类型错误" else "访问令牌类型错误"
            }
            claims.readLoginPrincipal()
        }.getOrElse { error ->
            if (error is AuthenticationException) throw error
            throw AuthenticationException(error.message ?: invalidMessage)
        }
    }

    private fun JWTClaimsSet.readLoginPrincipal(): LoginPrincipal {
        val userId = (getClaim(CLAIM_USER_ID) as? Number)?.toLong()
            ?: throw AuthenticationException("令牌缺少用户编号")
        val userType = (getClaim(CLAIM_USER_TYPE) as? Number)?.toInt()
            ?: throw AuthenticationException("令牌缺少用户类型")
        return LoginPrincipal(
            userId = userId,
            userType = userType,
            tenantId = (getClaim(CLAIM_TENANT_ID) as? Number)?.toLong(),
            permissions = getStringListClaim(CLAIM_PERMISSIONS).orEmpty().toSet(),
            roles = getStringListClaim(CLAIM_ROLES).orEmpty().toSet(),
        )
    }

    companion object {
        private const val CLAIM_TOKEN_TYPE = "type"
        private const val CLAIM_USER_ID = "userId"
        private const val CLAIM_USER_TYPE = "userType"
        private const val CLAIM_TENANT_ID = "tenantId"
        private const val CLAIM_PERMISSIONS = "permissions"
        private const val CLAIM_ROLES = "roles"
        private const val TOKEN_TYPE_ACCESS = "access"
        private const val TOKEN_TYPE_REFRESH = "refresh"
    }
}
