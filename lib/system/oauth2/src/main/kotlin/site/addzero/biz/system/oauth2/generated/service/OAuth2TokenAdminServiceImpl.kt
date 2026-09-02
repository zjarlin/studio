package site.addzero.biz.system.oauth2.generated.service

import site.addzero.biz.system.oauth2.*


import site.addzero.biz.system.oauth2.generated.entity.*
import site.addzero.biz.system.oauth2.generated.service.OAuth2TokenAdminService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.gt
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import java.time.Clock
import java.time.LocalDateTime

/**
 * 基于 Jimmer 的 OAuth2 管理端令牌服务。
 */
@Single
class OAuth2TokenAdminServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
    private val clock: Clock = Clock.systemDefaultZone(),
) : OAuth2TokenAdminService {
    private val context
        get() = callContextProvider.current

    override suspend fun findPage(
        pageNo: Int,
        pageSize: Int,
    ): PageResult<OAuth2AccessToken> = withContext(Dispatchers.IO) {
        val query = sqlClient.createQuery(OAuth2AccessToken::class) {
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            where(table.expiresTime gt LocalDateTime.now(clock))
            orderBy(table.id.desc())
            select(table.fetchBy { allScalarFields() })
        }
        if (pageSize == -1) {
            val rows = query.execute()
            return@withContext PageResult(rows, rows.size.toLong())
        }
        val page = query.fetchPage(pageNo - 1, pageSize)
        PageResult(page.rows, page.totalRowCount)
    }

    override suspend fun revoke(accessToken: String): Boolean =
        transaction {
            revokeToken(accessToken.requiredToken())
            true
        }

    override suspend fun revokeAll(accessTokens: List<String>): Boolean =
        transaction {
            if (accessTokens.isEmpty()) {
                throw ValidationException("请求参数 accessTokens 不能为空")
            }
            accessTokens.map(String::requiredToken).distinct().forEach { accessToken ->
                revokeToken(accessToken)
            }
            true
        }

    private fun revokeToken(accessToken: String) {
        val token = sqlClient.createQuery(OAuth2AccessToken::class) {
            where(table.accessToken eq accessToken)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull() ?: return
        sqlClient.entities.delete(OAuth2AccessToken::class, token.id)
        val refreshToken = sqlClient.createQuery(OAuth2RefreshToken::class) {
            where(table.refreshToken eq token.refreshToken)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.id)
        }.fetchOneOrNull()
        if (refreshToken != null) {
            sqlClient.entities.delete(OAuth2RefreshToken::class, refreshToken)
        }
    }
}

private fun String.requiredToken(): String = trim().takeIf(String::isNotEmpty)
    ?: throw ValidationException("访问令牌不能为空")
