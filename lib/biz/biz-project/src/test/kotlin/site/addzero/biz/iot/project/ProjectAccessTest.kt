package site.addzero.biz.iot.project

import com.zaxxer.hikari.HikariDataSource
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.core.AuthenticationException
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class ProjectAccessTest {
    @TempDir
    lateinit var directory: Path

    @Test
    fun `项目上下文复用成员和创建者并即时响应成员撤销`() {
        HikariDataSource().use { source ->
            source.jdbcUrl = "jdbc:sqlite:${directory.resolve("projects.db")}"
            source.maximumPoolSize = 1
            val migration = requireNotNull(javaClass.getResourceAsStream("/db/migration-sqlite/V20260927_010001__biz_project_baseline.sql"))
                .bufferedReader().use { it.readText() }
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    migration.split(';').filter(String::isNotBlank).forEach(statement::execute)
                    statement.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'乙','PROJECT',CURRENT_TIMESTAMP,2),(30,'删除项目','PROJECT',CURRENT_TIMESTAMP,1)")
                    statement.execute("UPDATE iot_project SET deleted=1 WHERE id=30")
                    statement.execute("INSERT INTO iot_project_do_user_mapping VALUES (10,1),(20,1),(10,2)")
                }
            }
            val context = ProjectTestContext()
            val access = ProjectAccess(source, context)
            assertFailsWith<AuthenticationException> { access.list() }
            context.principal = principal(1)
            assertEquals(setOf("10", "20"), access.list().map { it.id }.toSet())
            assertEquals("甲", access.requireAccess("10").name)
            assertFailsWith<AuthorizationException> { access.requireAccess("30") }
            assertFailsWith<ValidationException> { access.requireAccess("../10") }
            source.connection.use { connection ->
                connection.createStatement().use { it.execute("DELETE FROM iot_project_do_user_mapping WHERE user_id=1 AND iot_project_do_id=20") }
            }
            assertFailsWith<AuthorizationException> { access.requireAccess("20") }
            context.principal = principal(2)
            assertEquals(setOf("10", "20"), access.list().map { it.id }.toSet())
            context.principal = principal(4)
            assertEquals(emptyList(), access.list())
            context.principal = principal(4).copy(permissions = setOf("*:*"))
            assertEquals(setOf("10", "20"), access.list().map { it.id }.toSet())
        }
    }

    @Test
    fun `跨租户代访问一律拒绝——项目表没有 tenant_id，无法证明归属`() {
        HikariDataSource().use { source ->
            source.jdbcUrl = "jdbc:sqlite:${directory.resolve("cross-tenant.db")}"
            source.maximumPoolSize = 1
            val migration = requireNotNull(javaClass.getResourceAsStream("/db/migration-sqlite/V20260927_010001__biz_project_baseline.sql"))
                .bufferedReader().use { it.readText() }
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    migration.split(';').filter(String::isNotBlank).forEach(statement::execute)
                    statement.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'甲','PROJECT',CURRENT_TIMESTAMP,1)")
                }
            }
            val context = ProjectTestContext()
            val access = ProjectAccess(source, context)
            // 超级管理员在同一租户内可以看见全部项目。
            context.principal = principal(1).copy(permissions = setOf("*:*"))
            assertEquals(setOf("10"), access.list().map { it.id }.toSet())
            // 被访问租户与登录租户不同：即使是超管也必须拒绝，而不是返回无法证明归属的数据。
            context.visitTenantId = 2
            assertFailsWith<AuthorizationException> { access.list() }
            context.visitTenantId = 1
            assertEquals(setOf("10"), access.list().map { it.id }.toSet())
        }
    }

    private fun principal(id: Long) = LoginPrincipal(id, 1, 1, emptySet(), emptySet())
}

private class ProjectTestContext : CallContextProvider {
    var principal: LoginPrincipal? = null
    var visitTenantId: Long? = null
    override val current get() = CallContext(principal, visitTenantId ?: principal?.tenantId)
    override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
}
