package site.addzero.biz.iot.project

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException

/** 现有业务项目的可访问投影，不创建独立的组态工程身份。 */
data class AccessibleProject(val id: String, val name: String)

@Single
class ProjectAccess(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    fun list(): List<AccessibleProject> {
        val principal = context.current.principal ?: throw AuthenticationException()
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
