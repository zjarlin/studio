package site.addzero.biz.system.user

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.system.user.generated.dto.UserImportCompletedNotification
import site.addzero.biz.system.user.generated.dto.UserPageQuery
import site.addzero.biz.system.user.generated.dto.UserProfileUpdateCommand
import site.addzero.biz.system.user.generated.service.UserImportCompletionPublisher
import site.addzero.biz.system.user.generated.service.UserServiceImpl
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.web.RequestCallContextProvider
import java.nio.file.Path

/**
 * 切换被访问租户后，「我是谁」与「这个租户有哪些人」必须分开：
 * 前者按登录账号自身的归属定位，后者才按 visitTenantId 收窄。
 */
class UserProfileTenantScopeTest {
    @Test
    fun `切换访问租户后本人在别的租户仍能读到自己资料`(@TempDir directory: Path) = runBlocking {
        withSqliteFixture(directory) { provider, service ->
            provider.withVisitTenant(1L) {
                assertNotNull(service.findProfile(ADMIN_ID))
            }
            provider.withVisitTenant(OTHER_TENANT_ID) {
                // 资料面板依赖这条：查不到会让前端拿到 data=null 后整页报错。
                val profile = service.findProfile(ADMIN_ID)
                assertNotNull(profile)
                assertEquals(ADMIN_ID, profile?.id)
                assertEquals(ADMIN_TENANT_ID, profile?.tenantId)
                // 列表必须保持租户隔离：只看到被访问租户自己的账号，管理员不在其中。
                val page = service.findPage(UserPageQuery(pageNo = 1, pageSize = 10))
                assertEquals(1L, page.total)
                assertEquals(listOf(OTHER_USER_ID), page.list.map { it.id })
                // 只有「查自己」才免租户约束：查别人仍按被访问租户收窄，跨租户读不到。
                assertNotNull(service.findProfile(OTHER_USER_ID))
                // 改自己的资料在切换租户后同样要能用（唯一性校验按账号自身租户判定）。
                assertEquals(
                    true,
                    service.updateProfile(
                        ADMIN_ID,
                        UserProfileUpdateCommand(nickname = "超级管理员", email = "admin@example.test"),
                    ),
                )
                assertEquals("admin@example.test", service.findProfile(ADMIN_ID)?.email)
            }
            provider.withVisitTenant(ADMIN_TENANT_ID) {
                assertNull(service.findProfile(OTHER_USER_ID))
            }
        }
    }
}

private suspend fun <T> withSqliteFixture(
    directory: Path,
    block: suspend (RequestCallContextProvider, UserServiceImpl) -> T,
): T {
    val config = DatabaseConfig(
        jdbcUrl = "jdbc:sqlite:${directory.resolve("users.db")}", username = "", password = "",
        driverClassName = "org.sqlite.JDBC", migrationsEnabled = false,
    )
    return DatabaseRuntime.createDataSource(config).use { source ->
        source.connection.use { connection ->
            connection.createStatement().use { statement ->
                SQLITE_DDL.forEach(statement::execute)
                statement.execute(
                    """
                    INSERT INTO system_users (id, create_time, nickname, username, password, status, tenant_id, user_type)
                    VALUES ($ADMIN_ID, CURRENT_TIMESTAMP, '管理员', 'admin', 'x', 1, $ADMIN_TENANT_ID, 2)
                    """.trimIndent(),
                )
                statement.execute(
                    """
                    INSERT INTO system_users (id, create_time, nickname, username, password, status, tenant_id, user_type)
                    VALUES ($OTHER_USER_ID, CURRENT_TIMESTAMP, '水厂操作员', 'operator', 'x', 1, $OTHER_TENANT_ID, 1)
                    """.trimIndent(),
                )
            }
        }
        val manager = DatabaseRuntime.createConnectionManager(source)
        val provider = RequestCallContextProvider()
        val service = UserServiceImpl(
            sqlClient = DatabaseRuntime.createSqlClient(manager, config, provider),
            transaction = Transaction(manager),
            passwordHasher = BCryptPasswordHasher(),
            userImportCompletionPublisher = NoopImportCompletionPublisher,
            userService = TestSystemUserCrudService(),
            callContextProvider = provider,
        )
        block(provider, service)
    }
}

/**
 * 以「登录在租户 1 的账号，去访问另一个租户」的方式建立调用上下文，
 * 这正是超管在侧边栏切换租户后的真实状态。
 */
private suspend fun <T> RequestCallContextProvider.withVisitTenant(
    visitTenantId: Long,
    block: suspend () -> T,
): T = withCallContext(
    principal = LoginPrincipal(
        userId = ADMIN_ID, userType = 2, tenantId = ADMIN_TENANT_ID,
        permissions = emptySet(), roles = emptySet(),
    ),
    visitTenantId = visitTenantId,
    block = block,
)

private object NoopImportCompletionPublisher : UserImportCompletionPublisher {
    override suspend fun publish(notification: UserImportCompletedNotification) = Unit
}

private const val ADMIN_ID = 1L
private const val ADMIN_TENANT_ID = 1L
private const val OTHER_USER_ID = 2L
private const val OTHER_TENANT_ID = 2002L

private val SQLITE_DDL = listOf(
    """
    CREATE TABLE system_users (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, avatar TEXT, detail_address TEXT, email TEXT,
        entry_date DATE, id_card TEXT, login_date TIMESTAMP, login_ip TEXT, mobile TEXT,
        nation TEXT, native_place TEXT, nickname TEXT, password TEXT, realname TEXT, remark TEXT,
        sex TEXT, status INTEGER NOT NULL, tenant_id INTEGER, user_type INTEGER NOT NULL,
        username TEXT NOT NULL, work_no TEXT, current_area_id INTEGER
    )
    """.trimIndent(),
    """
    CREATE TABLE system_dept (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, email TEXT, leaf_flag INTEGER NOT NULL, name TEXT,
        phone TEXT, sort INTEGER, status INTEGER NOT NULL, tenant_id INTEGER, parent_id INTEGER,
        leader_user_id INTEGER
    )
    """.trimIndent(),
    """
    CREATE TABLE system_role (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, code TEXT NOT NULL, data_scope INTEGER, name TEXT,
        remark TEXT, data_scope_dept_ids TEXT, sort INTEGER, status INTEGER NOT NULL,
        tenant_id INTEGER, type INTEGER
    )
    """.trimIndent(),
    """
    CREATE TABLE system_menu (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, always_show INTEGER, component TEXT, component_name TEXT,
        icon TEXT, keep_alive INTEGER, name TEXT NOT NULL, path TEXT, permission TEXT,
        sort INTEGER NOT NULL, status INTEGER NOT NULL, type INTEGER NOT NULL, visible INTEGER,
        parent_id INTEGER
    )
    """.trimIndent(),
    """
    CREATE TABLE system_post (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, code TEXT NOT NULL, name TEXT, remark TEXT, sort INTEGER,
        status INTEGER NOT NULL
    )
    """.trimIndent(),
    """
    CREATE TABLE system_area (
        id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
        updater INTEGER, creator INTEGER, name TEXT, type INTEGER NOT NULL, parent_id INTEGER
    )
    """.trimIndent(),
    "CREATE TABLE system_user_dept (user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id))",
    "CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id))",
    "CREATE TABLE system_user_post (user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (user_id, post_id))",
    "CREATE TABLE role_menu_mapping (role_id INTEGER NOT NULL, menu_id INTEGER NOT NULL, PRIMARY KEY (role_id, menu_id))",
)
