package site.addzero.platform.web

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jose.crypto.MACVerifier
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.LoginPrincipal
import java.nio.charset.StandardCharsets
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Date
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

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

class JwtTokenService(
    private val settings: JwtSettings,
    private val clock: Clock = Clock.systemUTC(),
    private val revocationCache: KeyValueCacheStore? = null,
) {
    private val secret = settings.secret.toByteArray(StandardCharsets.UTF_8)
    private val signer = MACSigner(secret)
    private val verifier = MACVerifier(secret)
    private val revokedSessions = ConcurrentHashMap<String, Instant>()

    fun issue(principal: LoginPrincipal): IssuedTokens {
        val now = clock.instant()
        val accessExpiresAt = now.plusSeconds(settings.accessTokenSeconds)
        val refreshExpiresAt = now.plusSeconds(settings.refreshTokenSeconds)
        val sessionExpiresAt = maxOf(accessExpiresAt, refreshExpiresAt)
        val sessionId = UUID.randomUUID().toString()
        val accessToken = createToken(
            principal = principal,
            tokenType = TOKEN_TYPE_ACCESS,
            sessionId = sessionId,
            issuedAt = now,
            expiresAt = accessExpiresAt,
            sessionExpiresAt = sessionExpiresAt,
        )
        val refreshToken = createToken(
            principal = principal,
            tokenType = TOKEN_TYPE_REFRESH,
            sessionId = sessionId,
            issuedAt = now,
            expiresAt = refreshExpiresAt,
            sessionExpiresAt = sessionExpiresAt,
        )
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

    fun revokeAccessToken(token: String) {
        val claims = verifiedClaims(token, TOKEN_TYPE_ACCESS, "访问令牌无效", rejectRevoked = false)
        val sessionId = claims.sessionId()
        val sessionExpiresAt = claims.sessionExpiresAt()
        val expiresInSeconds = (Duration.between(clock.instant(), sessionExpiresAt).seconds + 1).coerceAtLeast(1)
        val cache = revocationCache
        if (cache != null) {
            cache.set(REVOCATION_NAMESPACE, sessionId, REVOKED_VALUE, expiresInSeconds)
            return
        }
        revokedSessions[sessionId] = sessionExpiresAt
    }

    private fun createToken(
        principal: LoginPrincipal,
        tokenType: String,
        sessionId: String,
        issuedAt: Instant,
        expiresAt: Instant,
        sessionExpiresAt: Instant,
    ): String {
        val claims = JWTClaimsSet.Builder()
            .jwtID(UUID.randomUUID().toString())
            .issuer(settings.issuer)
            .audience(settings.audience)
            .issueTime(Date.from(issuedAt))
            .expirationTime(Date.from(expiresAt))
            .claim(CLAIM_TOKEN_TYPE, tokenType)
            .claim(CLAIM_SESSION_ID, sessionId)
            .claim(CLAIM_SESSION_EXPIRES_AT, sessionExpiresAt.epochSecond)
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
        val claims = verifiedClaims(token, expectedType, invalidMessage)
        return claims.readLoginPrincipal()
    }

    private fun verifiedClaims(
        token: String,
        expectedType: String,
        invalidMessage: String,
        rejectRevoked: Boolean = true,
    ): JWTClaimsSet {
        val claims = runCatching {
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
            claims
        }.getOrElse { error ->
            if (error is AuthenticationException) throw error
            throw AuthenticationException(error.message ?: invalidMessage)
        }
        if (rejectRevoked && isSessionRevoked(claims.sessionId())) {
            throw AuthenticationException("令牌已注销")
        }
        return claims
    }

    private fun isSessionRevoked(sessionId: String): Boolean {
        val cache = revocationCache
        if (cache != null) {
            return cache.exists(REVOCATION_NAMESPACE, sessionId)
        }
        val expiresAt = revokedSessions[sessionId] ?: return false
        if (expiresAt.isAfter(clock.instant())) {
            return true
        }
        revokedSessions.remove(sessionId, expiresAt)
        return false
    }

    private fun JWTClaimsSet.sessionId(): String =
        getStringClaim(CLAIM_SESSION_ID)?.takeIf(String::isNotBlank)
            ?: jwtid?.takeIf(String::isNotBlank)
            ?: throw AuthenticationException("令牌缺少会话编号")

    private fun JWTClaimsSet.sessionExpiresAt(): Instant {
        val epochSecond = (getClaim(CLAIM_SESSION_EXPIRES_AT) as? Number)?.toLong()
        if (epochSecond != null) {
            return Instant.ofEpochSecond(epochSecond)
        }
        return expirationTime?.toInstant() ?: throw AuthenticationException("令牌缺少过期时间")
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
        private const val CLAIM_SESSION_ID = "sid"
        private const val CLAIM_SESSION_EXPIRES_AT = "sessionExpiresAt"
        private const val CLAIM_USER_ID = "userId"
        private const val CLAIM_USER_TYPE = "userType"
        private const val CLAIM_TENANT_ID = "tenantId"
        private const val CLAIM_PERMISSIONS = "permissions"
        private const val CLAIM_ROLES = "roles"
        private const val TOKEN_TYPE_ACCESS = "access"
        private const val TOKEN_TYPE_REFRESH = "refresh"
        private const val REVOCATION_NAMESPACE = "security:revoked-token-session"
        private const val REVOKED_VALUE = "1"
    }
}
