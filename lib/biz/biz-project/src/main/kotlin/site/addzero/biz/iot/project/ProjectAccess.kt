package site.addzero.biz.iot.project

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException

/** 现有业务项目的可访问投影，不创建独立的工程身份。 */
data class AccessibleProject(val id: String, val name: String)

@Single
class ProjectAccess(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    fun list(): List<AccessibleProject> {
        val call = context.current
        val principal = call.principal ?: throw AuthenticationException()
        // `iot_project` 没有 `tenant_id` 列（基模型是 NODE，迁移里显式 DROP 过），
        // 所以「被访问租户」与「登录租户」一旦不同，就没有任何列能证明这些项目属于哪个租户。
        // 宁可拒绝，也不返回无法证明归属的项目 —— 否则超管跨租户代访问会看到别家租户的项目名。
        // 支持多租户的前提是给 iot_project 补 tenant_id 并回填，届时这里换成真实的 SQL 收窄。
        if (call.visitTenantId != null && call.visitTenantId != principal.tenantId) {
            throw AuthorizationException("业务项目尚未支持跨租户访问")
        }
        val administrator = "*:*" in principal.permissions || "super_admin" in principal.roles
        return source.connection.use { connection ->
            connection.prepareStatement(
                """SELECT p.id, p.name FROM iot_project p
                    WHERE p.deleted = 0 AND (? OR p.creator = ? OR EXISTS (
                        SELECT 1 FROM iot_project_do_user_mapping m
                        WHERE m.iot_project_do_id = p.id AND m.user_id = ?
                    )) ORDER BY p.name, p.id""".trimIndent(),
            ).use { statement ->
                statement.setBoolean(1, administrator)
                statement.setLong(2, principal.userId)
                statement.setLong(3, principal.userId)
                statement.executeQuery().use { rows ->
                    buildList {
                        while (rows.next()) {
                            val id = rows.getLong("id").toString()
                            add(AccessibleProject(id, rows.getString("name") ?: id))
                        }
                    }
                }
            }
        }
    }

    fun requireAccess(id: String): AccessibleProject {
        if (id.toLongOrNull()?.let { it > 0 && it.toString() == id } != true) {
            throw ValidationException("项目标识不合法")
        }
        return list().find { it.id == id } ?: throw AuthorizationException("项目不存在或您不是项目成员")
    }
}
