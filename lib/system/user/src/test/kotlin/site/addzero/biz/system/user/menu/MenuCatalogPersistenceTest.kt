package site.addzero.biz.system.user.menu

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.persistence.InProcessDatabaseLock
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.model.BaseCreateTimeDraftInterceptor
import site.addzero.platform.persistence.model.BaseUpdateTimeDraftInterceptor
import site.addzero.platform.web.RequestCallContextProvider
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.nio.file.Path

class MenuCatalogPersistenceTest {
    @Test
    fun `物化菜单保留旧 ID 与授权且覆盖在重同步移除重装后仍生效`(@TempDir directory: Path) = runBlocking {
        val config = DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("menus.db")}", username = "", password = "",
            driverClassName = "org.sqlite.JDBC", migrationsEnabled = false,
        )
        DatabaseRuntime.createDataSource(config).use { source ->
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("""
                        CREATE TABLE system_menu (
                            id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
                            creator BIGINT, updater BIGINT, name TEXT NOT NULL, permission TEXT,
                            type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id BIGINT, path TEXT,
                            icon TEXT, component TEXT, component_name TEXT, status INTEGER NOT NULL,
                            visible BOOLEAN, keep_alive BOOLEAN, always_show BOOLEAN
                        )
                    """.trimIndent())
                    val migration = requireNotNull(javaClass.getResourceAsStream(
                        "/db/migration-sqlite/V20261106_180000__menu_metadata_overrides.sql",
                    )).bufferedReader().use { it.readText() }
                    statement.execute(migration)
                    statement.execute("CREATE TABLE role_menu_mapping (role_id BIGINT, menu_id BIGINT REFERENCES system_menu(id))")
                    statement.execute("""
                        INSERT INTO system_menu (id, create_time, name, type, sort, path, component, status, visible)
                        VALUES (17, CURRENT_TIMESTAMP, '现有名称', 2, 7, '/items', 'items/index', 1, 1)
                    """.trimIndent())
                    statement.execute("INSERT INTO role_menu_mapping VALUES (3, 17)")
                }
            }
            val manager = DatabaseRuntime.createConnectionManager(source)
            val client = DatabaseRuntime.createSqlClient(
                manager, config, RequestCallContextProvider(),
                draftInterceptors = listOf(BaseCreateTimeDraftInterceptor(), BaseUpdateTimeDraftInterceptor()),
            )
            val service = MenuCatalogService(client, Transaction(manager), InProcessDatabaseLock(), jacksonObjectMapper())
            val manifest = MenuCatalog(1, "host", listOf("@example/items"), listOf(declaration()))
            assertEquals(1, service.synchronize(manifest))
            val firstUpdateTime = client.findById(SystemMenu::class, 17L)?.updateTime
            assertEquals(1, service.synchronize(manifest))
            assertEquals(firstUpdateTime, client.findById(SystemMenu::class, 17L)?.updateTime)
            assertTrue(service.hasDefaults(17))
            assertEquals("现有名称", client.findById(SystemMenu::class, 17L)?.name)
            val changed = SystemMenu {
                id = 17
                name = "人工覆盖"
                visible = false
            }
            client.save(changed)
            service.synchronize(manifest.copy(menus = listOf(declaration().copy(name = "新默认", icon = "new"))))
            val saved = requireNotNull(client.findById(SystemMenu::class, 17L))
            assertEquals("人工覆盖", saved.name)
            assertEquals("new", saved.icon)
            assertEquals(false, saved.visible)
            service.synchronize(manifest.copy(packages = emptyList(), menus = emptyList()))
            assertEquals(0, client.findById(SystemMenu::class, 17L)?.status)
            service.synchronize(manifest)
            assertEquals(1, client.findById(SystemMenu::class, 17L)?.status)
            assertEquals("人工覆盖", client.findById(SystemMenu::class, 17L)?.name)
            assertTrue(service.reset(17))
            assertEquals("设备", client.findById(SystemMenu::class, 17L)?.name)
            assertFalse(service.reset(99))
            // 保存与默认值相同的值也表示人工意图，源码更新不得覆盖。
            val pinned = SystemMenu { id = 17; name = "设备"; path = "/custom-items" }
            val operations = PersistentCrudOperations(
                SystemMenu::class, client, Transaction(manager), RequestCallContextProvider(),
                mutationSpi = MenuOverrides(client, jacksonObjectMapper()),
            )
            operations.update(pinned)
            service.synchronize(manifest.copy(menus = listOf(declaration().copy(name = "源码新名", path = "/source-items", component = "moved/index"))))
            assertEquals("设备", client.findById(SystemMenu::class, 17L)?.name)
            assertEquals("moved/index", client.findById(SystemMenu::class, 17L)?.component)
            assertEquals("/custom-items", client.findById(SystemMenu::class, 17L)?.path)
            assertTrue(service.reset(17))
            assertEquals("源码新名", client.findById(SystemMenu::class, 17L)?.name)
            assertEquals("/source-items", client.findById(SystemMenu::class, 17L)?.path)

            // 页面包改名（metaId 换前缀）后仍是同一条菜单：必须接管原元数据行，
            // 不能按新 identity 再插一行——system_menu_metadata.menu_id 上有唯一约束。
            // 换包只改 metaId/packageName；名称、component、path 与当前源码默认值保持一致。
            val renamed = declaration().copy(
                name = "源码新名", component = "moved/index", path = "/source-items",
                metaId = "@example/items-v2:items", packageName = "@example/items-v2",
            )
            assertEquals(1, service.synchronize(manifest.copy(packages = listOf("@example/items-v2"), menus = listOf(renamed))))
            // 换包只改身份，不改已经生效的菜单名称。
            assertEquals("源码新名", client.findById(SystemMenu::class, 17L)?.name)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT id, menu_id FROM system_menu_metadata ORDER BY menu_id").use { rows ->
                        assertTrue(rows.next())
                        assertEquals("host:${renamed.metaId}", rows.getString(1))
                        assertEquals(17L, rows.getLong(2))
                        assertFalse(rows.next())
                    }
                }
            }
            assertTrue(service.hasDefaults(17))
            service.synchronize(manifest)

            val fresh = declaration().copy(metaId = "@example/items:new", component = "new/index", path = "/new")
            val expanded = manifest.copy(menus = manifest.menus + fresh)
            service.synchronize(expanded)
            val freshId = stableMenuId("host:${fresh.metaId}")
            assertEquals("设备", client.findById(SystemMenu::class, freshId)?.name)
            client.deleteById(SystemMenu::class, freshId)
            service.synchronize(expanded)
            assertEquals(0, client.findById(SystemMenu::class, freshId)?.status)
            assertTrue(service.reset(freshId))
            assertEquals(1, client.findById(SystemMenu::class, freshId)?.status)

            val group = declaration().copy(
                metaId = "directory:/group", packageName = "", type = 1, component = "", path = "/group",
            )
            val groupedPage = declaration().copy(
                metaId = "@example/items:grouped", component = "grouped/index", path = "grouped", parentMetaId = group.metaId,
            )
            service.synchronize(manifest.copy(menus = manifest.menus + group + groupedPage))
            val groupId = stableMenuId("host:${group.metaId}")
            val legacyChild = menuDraft(18L, declaration().copy(component = "legacy/index").values(groupId))
            client.save(legacyChild)
            service.synchronize(manifest)
            assertEquals(1, client.findById(SystemMenu::class, groupId)?.status)
            assertEquals(1, client.findById(SystemMenu::class, 18L)?.status)
            assertEquals(0, client.findById(SystemMenu::class, stableMenuId("host:${groupedPage.metaId}"))?.status)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT menu_id FROM role_menu_mapping WHERE role_id = 3").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(17L, rows.getLong(1))
                        assertFalse(rows.next())
                    }
                }
            }
        }
    }

    @Test
    fun `已有元数据时同构旧菜单合并授权后删除`(@TempDir directory: Path) = runBlocking {
        val config = DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("menus.db")}", username = "", password = "",
            driverClassName = "org.sqlite.JDBC", migrationsEnabled = false,
        )
        DatabaseRuntime.createDataSource(config).use { source ->
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("""
                        CREATE TABLE system_menu (
                            id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
                            creator BIGINT, updater BIGINT, name TEXT NOT NULL, permission TEXT,
                            type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id BIGINT, path TEXT,
                            icon TEXT, component TEXT, component_name TEXT, status INTEGER NOT NULL,
                            visible BOOLEAN, keep_alive BOOLEAN, always_show BOOLEAN
                        )
                    """.trimIndent())
                    val migration = requireNotNull(javaClass.getResourceAsStream(
                        "/db/migration-sqlite/V20261106_180000__menu_metadata_overrides.sql",
                    )).bufferedReader().use { it.readText() }
                    statement.execute(migration)
                    statement.execute("CREATE TABLE role_menu_mapping (role_id BIGINT, menu_id BIGINT REFERENCES system_menu(id))")
                }
            }
            val manager = DatabaseRuntime.createConnectionManager(source)
            val client = DatabaseRuntime.createSqlClient(
                manager, config, RequestCallContextProvider(),
                draftInterceptors = listOf(BaseCreateTimeDraftInterceptor(), BaseUpdateTimeDraftInterceptor()),
            )
            val service = MenuCatalogService(client, Transaction(manager), InProcessDatabaseLock(), jacksonObjectMapper())
            val manifest = MenuCatalog(1, "host", listOf("@example/items"), listOf(declaration()))
            assertEquals(1, service.synchronize(manifest))
            val keeperId = stableMenuId("host:${declaration().metaId}")
            assertEquals(1, client.findById(SystemMenu::class, keeperId)?.status)

            // 模拟 Flyway 种子或外部写入在声明行之外又插了一行同构菜单，并带着角色授权。
            val duplicate = menuDraft(17L, declaration().values(0L))
            client.save(duplicate)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("INSERT INTO role_menu_mapping VALUES (3, 17)")
                    statement.execute("INSERT INTO role_menu_mapping VALUES (4, 17)")
                }
            }

            assertEquals(1, service.synchronize(manifest))
            assertEquals(null, client.findById(SystemMenu::class, 17L))
            assertEquals(1, client.findById(SystemMenu::class, keeperId)?.status)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT role_id, menu_id FROM role_menu_mapping ORDER BY role_id").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(3L, rows.getLong(1))
                        assertEquals(keeperId, rows.getLong(2))
                        assertTrue(rows.next())
                        assertEquals(4L, rows.getLong(1))
                        assertEquals(keeperId, rows.getLong(2))
                        assertFalse(rows.next())
                    }
                    statement.executeQuery("SELECT COUNT(*) FROM system_menu_metadata").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(1, rows.getInt(1))
                    }
                }
            }
        }
    }
}
