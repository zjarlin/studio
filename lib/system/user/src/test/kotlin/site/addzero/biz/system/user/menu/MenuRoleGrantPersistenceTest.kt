package site.addzero.biz.system.user.menu

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.system.user.BCryptPasswordHasher
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.biz.system.user.generated.service.SystemAuthenticationServiceImpl
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.persistence.InProcessDatabaseLock
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.model.BaseCreateTimeDraftInterceptor
import site.addzero.platform.persistence.model.BaseUpdateTimeDraftInterceptor
import site.addzero.platform.web.RequestCallContextProvider
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.nio.file.Path

/**
 * 图元菜单（源码编译出的页面菜单）是全局共享资源：菜单行只有一份、没有租户列，
 * 可见性完全由角色的 role_menu_mapping 授权决定。
 *
 * 这组断言把三条结论固定在真实持久化 + 真实登录快照链路上：
 * 1. 同步菜单目录不会自动创建任何角色授权（授权是管理员的显式动作）；
 * 2. 只给租户 A 的角色授权时，租户 B 的用户看不到该菜单；
 * 3. 给租户 B 的角色授权后，两个租户看到的是同一个 menu_id（不按租户复制菜单行）。
 */
class MenuRoleGrantPersistenceTest {
    @Test
    fun `图元菜单全局共享，按角色授权后跨租户可见且不复制菜单行`(@TempDir directory: Path) = runBlocking {
        val config = DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("menu-grant.db")}", username = "", password = "",
            driverClassName = "org.sqlite.JDBC", migrationsEnabled = false,
        )
        DatabaseRuntime.createDataSource(config).use { source ->
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute(
                        """
                        CREATE TABLE system_menu (
                            id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
                            creator BIGINT, updater BIGINT, name TEXT NOT NULL, permission TEXT,
                            type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id BIGINT, path TEXT,
                            icon TEXT, component TEXT, component_name TEXT, status INTEGER NOT NULL,
                            visible BOOLEAN, keep_alive BOOLEAN, always_show BOOLEAN
                        )
                        """.trimIndent(),
                    )
                    val migration = requireNotNull(
                        javaClass.getResourceAsStream("/db/migration-sqlite/V20261106_180000__menu_metadata_overrides.sql"),
                    ).bufferedReader().use { it.readText() }
                    statement.execute(migration)
                    statement.execute("CREATE TABLE role_menu_mapping (role_id BIGINT, menu_id BIGINT REFERENCES system_menu(id))")
                    statement.execute(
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
                    )
                    statement.execute(
                        """
                        CREATE TABLE system_role (
                            id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
                            updater INTEGER, creator INTEGER, code TEXT NOT NULL, data_scope INTEGER, name TEXT,
                            remark TEXT, data_scope_dept_ids TEXT, sort INTEGER, status INTEGER NOT NULL,
                            tenant_id INTEGER, type INTEGER
                        )
                        """.trimIndent(),
                    )
                    statement.execute(
                        """
                        CREATE TABLE system_dept (
                            id INTEGER NOT NULL PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
                            updater INTEGER, creator INTEGER, email TEXT, leaf_flag INTEGER NOT NULL, name TEXT,
                            phone TEXT, sort INTEGER, status INTEGER NOT NULL, tenant_id INTEGER, parent_id INTEGER,
                            leader_user_id INTEGER
                        )
                        """.trimIndent(),
                    )
                    statement.execute(
                        "CREATE TABLE system_user_dept (user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id))",
                    )
                    statement.execute(
                        "CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id))",
                    )
                }
            }
            val manager = DatabaseRuntime.createConnectionManager(source)
            val client = DatabaseRuntime.createSqlClient(
                manager, config, RequestCallContextProvider(),
                draftInterceptors = listOf(BaseCreateTimeDraftInterceptor(), BaseUpdateTimeDraftInterceptor()),
            )
            val catalogService = MenuCatalogService(client, Transaction(manager), InProcessDatabaseLock(), jacksonObjectMapper())
            val password = BCryptPasswordHasher().hash("secret")
            val authentication = SystemAuthenticationServiceImpl(client, BCryptPasswordHasher())

            val page = declaration()
            val button = MenuDeclaration(
                metaId = "${page.packageName}:${page.metaId.substringAfter(':')}#btn-new", packageName = page.packageName,
                name = "新增", component = "", path = "", parentMetaId = page.metaId, icon = "", sort = 1,
                type = 3, visible = true, status = 1, keepAlive = true, alwaysShow = true, permission = "example:items:new",
            )
            val catalog = MenuCatalog(1, "host", listOf(page.packageName), listOf(page, button))
            assertEquals(2, catalogService.synchronize(catalog))
            val pageId = stableMenuId("host:${page.metaId}")
            val buttonId = stableMenuId("host:${button.metaId}")

            // 两个租户各一个普通角色，外加一个超管；用户密码统一是 secret。
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO system_role (id, create_time, code, name, status, tenant_id, type) VALUES (10, CURRENT_TIMESTAMP, 'ops', '运维', 1, 1, 1)")
                    statement.execute("INSERT INTO system_role (id, create_time, code, name, status, tenant_id, type) VALUES (20, CURRENT_TIMESTAMP, 'viewer', '访客', 1, 2, 1)")
                    statement.execute("INSERT INTO system_role (id, create_time, code, name, status, tenant_id, type) VALUES (30, CURRENT_TIMESTAMP, '$SUPER_ADMIN_ROLE', '超管', 1, 3, 1)")
                    listOf(100L to 1L, 200L to 2L, 300L to 3L).forEach { (userId, tenantId) ->
                        statement.execute(
                            "INSERT INTO system_users (id, create_time, status, tenant_id, user_type, username, password) VALUES ($userId, CURRENT_TIMESTAMP, 1, $tenantId, 1, 'user$userId', '$password')",
                        )
                    }
                    statement.execute("INSERT INTO system_user_role VALUES (100, 10)")
                    statement.execute("INSERT INTO system_user_role VALUES (200, 20)")
                    statement.execute("INSERT INTO system_user_role VALUES (300, 30)")
                }
            }

            fun roleGrants(): List<Pair<Long, Long>> = source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT role_id, menu_id FROM role_menu_mapping ORDER BY role_id, menu_id").use { rows ->
                        buildList {
                            while (rows.next()) {
                                add(rows.getLong(1) to rows.getLong(2))
                            }
                        }
                    }
                }
            }

            suspend fun menuIdsOf(userId: Long): List<Long> {
                val snapshot = requireNotNull(authentication.findPermissionSnapshot(userId))
                return snapshot.menus.map(SystemMenu::id)
            }

            // 1. 同步只物化菜单，不替管理员做授权：三个角色的授权表都是空的。
            assertTrue(roleGrants().isEmpty())
            assertTrue(menuIdsOf(100L).isEmpty())
            assertTrue(menuIdsOf(200L).isEmpty())
            // 超管走兜底分支，不需要授权也能看到菜单。
            assertEquals(listOf(pageId), menuIdsOf(300L))

            // 2. 只给租户 1 的角色授权：租户 1 的用户看到页面与按钮，租户 2 仍然看不到。
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO role_menu_mapping VALUES (10, $pageId)")
                    statement.execute("INSERT INTO role_menu_mapping VALUES (10, $buttonId)")
                }
            }
            assertEquals(listOf(pageId), menuIdsOf(100L))
            assertTrue(menuIdsOf(200L).isEmpty())
            val opsSnapshot = requireNotNull(authentication.findPermissionSnapshot(100L))
            assertEquals(setOf("ops"), opsSnapshot.roles)
            assertEquals(setOf("example:items:new"), opsSnapshot.permissions)
            // 按钮不参与路由（type 3 被过滤掉），只通过权限码进入快照：授权到页面 + 按钮，得到 1 个页面 + 1 个权限。
            assertEquals(page.name, opsSnapshot.menus.single().name)
            assertEquals(buttonId, roleGrants().single { it.first == 10L && it.second != pageId }.second)

            // 3. 授权租户 2 的角色指向同一个菜单行：菜单不复制，只是多一条角色授权。
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO role_menu_mapping VALUES (20, $pageId)")
                    statement.execute("INSERT INTO role_menu_mapping VALUES (20, $buttonId)")
                }
            }
            assertEquals(listOf(pageId), menuIdsOf(200L))
            assertEquals(
                listOf(10L to pageId, 10L to buttonId, 20L to pageId, 20L to buttonId).sortedWith(compareBy({ it.first }, { it.second })),
                roleGrants().sortedWith(compareBy({ it.first }, { it.second })),
            )
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT COUNT(*) FROM system_menu").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(2, rows.getInt(1))
                    }
                }
            }

            // 4. 停用菜单后所有角色（含超管）都看不到：授权与启用状态是两道门，不互相顶替。
            client.save(SystemMenu { id = pageId; status = 0 })
            assertTrue(menuIdsOf(100L).isEmpty())
            assertTrue(menuIdsOf(300L).isEmpty())
            client.save(SystemMenu { id = pageId; status = 1 })
            assertEquals(listOf(pageId), menuIdsOf(100L))

            // 5. 重新同步同一份目录不会清掉角色授权，也不会新增菜单行。
            assertEquals(2, catalogService.synchronize(catalog))
            assertEquals(listOf(pageId), menuIdsOf(100L))
            assertEquals(listOf(pageId), menuIdsOf(200L))
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT COUNT(*) FROM system_menu").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(2, rows.getInt(1))
                    }
                }
            }
            assertFalse(roleGrants().isEmpty())
        }
    }
}
