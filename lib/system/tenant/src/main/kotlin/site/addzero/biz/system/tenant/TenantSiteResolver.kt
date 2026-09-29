package site.addzero.biz.system.tenant

import site.addzero.biz.system.tenant.generated.constants.TenantConstants.ENABLED_STATUS
import site.addzero.biz.system.tenant.generated.constants.TenantConstants.FORBIDDEN_WEBSITE_CHARACTERS
import site.addzero.biz.system.tenant.generated.constants.TenantConstants.MAX_MATCH_COUNT
import site.addzero.biz.system.tenant.generated.constants.TenantConstants.MAX_WEBSITE_LENGTH
import site.addzero.biz.system.tenant.generated.constants.TenantConstants.TENANT_SITE_CONFLICT
import site.addzero.biz.system.tenant.generated.dto.TenantSiteSummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.sql
import org.koin.core.annotation.Single
import site.addzero.biz.system.tenant.generated.entity.*
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import java.time.LocalDateTime
import java.util.Locale

/** 根据站点标识解析可登录租户。 */
interface TenantSiteResolver {
    suspend fun resolve(website: String): TenantSiteSummary?
}

@Single
class TenantSiteResolverImpl(
    private val sqlClient: KSqlClient,
    private val databaseConfig: DatabaseConfig,
) : TenantSiteResolver {
    override suspend fun resolve(website: String): TenantSiteSummary? = withContext(Dispatchers.IO) {
        val normalizedWebsite = normalizeTenantWebsite(website)
        val now = LocalDateTime.now()
        val matches = sqlClient.createQuery(Tenant::class) {
            where(table.status eq ENABLED_STATUS)
            where(or(table.expireTime.isNull(), table.expireTime ge now))
            where(
                sql(Boolean::class, tenantWebsiteMatchSql(databaseConfig.jdbcUrl)) {
                    expression(table.websites)
                    value(normalizedWebsite)
                },
            )
            orderBy(table.id)
            select(table.id, table.name)
        }.limit(MAX_MATCH_COUNT).execute()

        if (matches.size > 1) {
            throw BusinessException(TENANT_SITE_CONFLICT, "站点绑定存在冲突")
        }
        matches.firstOrNull()?.let { row ->
            TenantSiteSummary(
                id = row._1,
                name = row._2,
            )
        }
    }
}

internal fun normalizeTenantWebsite(website: String): String {
    val normalized = website.trim().lowercase(Locale.ROOT).removeSuffix(".")
    if (normalized.isEmpty()) {
        throw ValidationException("请求参数 website 不能为空")
    }
    if (normalized.length > MAX_WEBSITE_LENGTH || normalized.any { character ->
            character.isWhitespace() || character.isISOControl() || character in FORBIDDEN_WEBSITE_CHARACTERS
        }
    ) {
        throw ValidationException("请求参数 website 格式错误")
    }
    return normalized
}

private const val WEBSITE_MATCH_SQL =
    "exists (select 1 from jsonb_array_elements_text(%e) as site(value) " +
        "where lower(rtrim(btrim(site.value), '.')) = %v)"

internal fun tenantWebsiteMatchSql(jdbcUrl: String): String =
    if (jdbcUrl.startsWith("jdbc:sqlite:")) {
        "exists (select 1 from json_each(%e) as site where lower(rtrim(trim(site.value), '.')) = %v)"
    } else {
        WEBSITE_MATCH_SQL
    }
