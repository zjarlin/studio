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
 * 这组断言把真实首页菜单的授权行为固定在持久化 + 登录快照链路上：
 * 1. 同步菜单目录不会自动创建角色授权；
 * 2. 租户 A 的角色授权后才可见首页；
 * 3. 租户 B 的角色授权后看到与租户 A 相同的 menu_id，且首页菜单只有一份；
 * 4. 重复同步不丢授权、不新增菜单；
 * 5. 停用首页后所有用户（含超管）都不可见；
 * 6. 权限快照只有首页页面权限，不包含按钮授权。
 */
class MenuRoleGrantPersistenceTest {
    @Test
    fun `真实首页菜单全局共享，按角色授权后跨租户可见且不复制菜单行`(@TempDir directory: Path) = runBlocking {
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

            val homePermission = "scada:page:home_overview:view"
            val homeMenu = declaration().copy(
                name = "首页",
                path = "/home",
                component = "scada/home/index",
                componentName = "ApplicationHome",
                permission = homePermission,
                type = 2,
                keepAlive = false,
                visible = true,
                status = 1,
            )
            val catalog = MenuCatalog(1, "host", listOf(homeMenu.packageName), listOf(homeMenu))
            assertEquals(1, catalogService.synchronize(catalog))
            val homeMenuId = stableMenuId("host:${homeMenu.metaId}")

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

            fun assertSingleHomeMenu() {
                source.connection.use { connection ->
                    connection.createStatement().use { statement ->
                        statement.executeQuery(
                            """
                            SELECT id, name, path, component, component_name, permission, type,
                                   keep_alive, visible, status
                            FROM system_menu
                            """.trimIndent(),
                        ).use { rows ->
                            assertTrue(rows.next())
                            assertEquals(homeMenuId, rows.getLong("id"))
                            assertEquals("首页", rows.getString("name"))
                            assertEquals("/home", rows.getString("path"))
                            assertEquals("scada/home/index", rows.getString("component"))
                            assertEquals("ApplicationHome", rows.getString("component_name"))
                            assertEquals(homePermission, rows.getString("permission"))
                            assertEquals(2, rows.getInt("type"))
                            assertEquals(false, rows.getBoolean("keep_alive"))
                            assertEquals(true, rows.getBoolean("visible"))
                            assertEquals(1, rows.getInt("status"))
                            assertFalse(rows.next(), "system_menu 只允许存在一条首页菜单")
                        }
                    }
                }
            }

            // 1. 同步只物化首页菜单，不替管理员创建任何角色授权。
            assertTrue(roleGrants().isEmpty())
            assertSingleHomeMenu()
            assertTrue(menuIdsOf(100L).isEmpty())
            assertTrue(menuIdsOf(200L).isEmpty())
            // 超管走可见性兜底分支，不依赖 role_menu_mapping。
            assertEquals(listOf(homeMenuId), menuIdsOf(300L))

            // 2. 租户 A 的角色在授权前看不到首页，授权后才能看到。
            assertTrue(menuIdsOf(100L).isEmpty())
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO role_menu_mapping VALUES (10, $homeMenuId)")
                }
            }
            assertEquals(listOf(homeMenuId), menuIdsOf(100L))
            assertEquals(listOf(10L to homeMenuId), roleGrants())

            // 3. 租户 B 的角色授权前不可见；授权后与租户 A 共用同一首页菜单行。
            assertTrue(menuIdsOf(200L).isEmpty())
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO role_menu_mapping VALUES (20, $homeMenuId)")
                }
            }
            assertEquals(listOf(homeMenuId), menuIdsOf(200L))
            assertEquals(menuIdsOf(100L), menuIdsOf(200L))
            assertEquals(listOf(10L to homeMenuId, 20L to homeMenuId), roleGrants())
            assertSingleHomeMenu()

            // 4. 重复同步同一份目录不会清掉两条角色授权，也不会新增菜单行。
            val grantsBeforeResync = roleGrants()
            assertEquals(1, catalogService.synchronize(catalog))
            assertEquals(grantsBeforeResync, roleGrants())
            assertEquals(listOf(homeMenuId), menuIdsOf(100L))
            assertEquals(listOf(homeMenuId), menuIdsOf(200L))
            assertSingleHomeMenu()

            // 5. 停用首页后所有角色（含超管）都不可见：授权与启用状态是两道独立的门。
            client.save(SystemMenu { id = homeMenuId; status = 0 })
            assertTrue(menuIdsOf(100L).isEmpty())
            assertTrue(menuIdsOf(200L).isEmpty())
            assertTrue(menuIdsOf(300L).isEmpty())
            client.save(SystemMenu { id = homeMenuId; status = 1 })
            assertEquals(listOf(homeMenuId), menuIdsOf(100L))
            assertEquals(listOf(homeMenuId), menuIdsOf(200L))

            // 6. 登录快照只包含首页页面权限；没有按钮菜单，也不会产生任何按钮授权。
            val tenantASnapshot = requireNotNull(authentication.findPermissionSnapshot(100L))
            val tenantBSnapshot = requireNotNull(authentication.findPermissionSnapshot(200L))
            assertEquals(setOf("ops"), tenantASnapshot.roles)
            assertEquals(setOf("viewer"), tenantBSnapshot.roles)
            assertEquals(setOf(homePermission), tenantASnapshot.permissions)
            assertEquals(setOf(homePermission), tenantBSnapshot.permissions)
            assertEquals("首页", tenantASnapshot.menus.single().name)
            assertEquals("首页", tenantBSnapshot.menus.single().name)
        }
    }
}
