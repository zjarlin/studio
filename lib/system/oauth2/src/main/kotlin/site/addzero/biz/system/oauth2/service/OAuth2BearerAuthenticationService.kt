package site.addzero.biz.system.oauth2.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.oauth2.generated.dto.OAuth2BearerPrincipal
import site.addzero.biz.system.oauth2.generated.entity.OAuth2AccessToken
import site.addzero.biz.system.oauth2.generated.entity.accessToken
import site.addzero.biz.system.oauth2.generated.entity.fetchBy
import site.addzero.biz.system.oauth2.generated.service.OAuth2BearerAuthenticator
import site.addzero.platform.core.LoginPrincipal
import java.time.Clock
import java.time.LocalDateTime

/** 基于访问令牌表的 OAuth2 opaque token 认证服务。 */
@Single
class OAuth2BearerAuthenticationService(
    private val sqlClient: KSqlClient,
    private val clock: Clock = Clock.systemDefaultZone(),
) : OAuth2BearerAuthenticator {
    override suspend fun authenticate(token: String): OAuth2BearerPrincipal? = withContext(Dispatchers.IO) {
        val accessToken = sqlClient.createQuery(OAuth2AccessToken::class) {
            where(table.accessToken eq token)
            select(table.fetchBy { allScalarFields() })
        }.execute().firstOrNull() ?: return@withContext null
        if (accessToken.expiresTime.isBefore(LocalDateTime.now(clock))) {
            return@withContext null
        }
        OAuth2BearerPrincipal(
            login = LoginPrincipal(
                userId = accessToken.userId,
                userType = accessToken.userType,
                tenantId = accessToken.tenantId,
                permissions = emptySet(),
                roles = emptySet(),
            ),
            scopes = accessToken.scopes.orEmpty().toSet(),
        )
    }
}
