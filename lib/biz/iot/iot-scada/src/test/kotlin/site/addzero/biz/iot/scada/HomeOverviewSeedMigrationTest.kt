package site.addzero.biz.iot.scada

import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import tools.jackson.databind.ObjectMapper
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.Connection
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class HomeOverviewSeedMigrationTest {
    private val mapper = ObjectMapper()

    @Test
    fun `首页图元种子可读取且重复迁移不新增资产或历史`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("home-seed.db"))
        val seedSql = seedSql("/db/migration-sqlite/V20261115_020000__seed_home_overview_symbol.sql")
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use(::assertSeed)

            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            val store = ScadaAssetStore(database, context)
            // 图库现在同时含 254 条内置工业图元，首页图元只是其中之一，必须按 code 取。
            context.permissions = setOf("scada:engineering:access")
            assertEquals("custom_home_overview", store.symbols().single { it.code == "custom_home_overview" }.code)

            // 图库现在同时含 254 条内置工业图元，历史列表按 id 倒序，首页图元已经不在首页面上；
            // 直接按资产标识过滤，别依赖分页边界。
            context.permissions = setOf("scada:symbol:access")
            val change = store
                .changes(store.symbols().single { it.code == "custom_home_overview" }.id, 1, 10, symbolsOnly = true)
                .list.single()
            val version = store.version(change.assetId, change.id, symbolsOnly = true)
            assertEquals("CREATE", change.action)
            assertEquals(390825, change.contentBytes)
            assertEquals(7, version.content["html"].let { it as Map<*, *> }["sourcePackage"].let { it as Map<*, *> }
                .let { packageValue -> (packageValue["files"] as List<*>).size })

            context.tenant = 77
            context.permissions = setOf("scada:page:home_overview:view")
            val pages = ScadaPageStore(database, context, store)
            val global = pages.read("home_overview")
            assertEquals("首页", global.name)
            assertEquals("1", global.revision)
            assertEquals("home_overview", global.screenCode)
            assertEquals("1", global.stateRevision)
            assertEquals(2, global.assets.size)
            val globalScreen = global.assets.single { it.kind == "SCREEN" }
            val drawing = globalScreen.content["scadaDrawing"] as Map<*, *>
            val node = (drawing["nodes"] as List<*>).single() as Map<*, *>
            assertEquals("home_0", node["id"])
            assertEquals("custom_home_overview", node["symbol"])
            val symbolConfig = node["config"] as Map<*, *>
            val props = symbolConfig["componentProps"] as Map<*, *>
            assertEquals(3, (props["entries"] as List<*>).size)
            assertEquals(3, (props["tips"] as List<*>).size)
            assertTrue(global.assets.single { it.kind == "SYMBOL" }.content.containsKey("html"))

            context.permissions = setOf("scada:symbol:access")
            assertFailsWith<AuthorizationException> { pages.read("home_overview") }

            context.permissions = setOf("scada:engineering:access")
            val tenantState = store.saveDrawings(
                ScadaDrawingSave(
                    store.state().revision,
                    listOf(
                        mapOf(
                            "id" to "home_overview",
                            "name" to "租户首页",
                            "scadaDrawing" to mapOf("nodes" to emptyList<Any>()),
                        ),
                    ),
                    emptyMap(),
                ),
            )
            pages.publish(
                ScadaPagePublish(
                    "home_overview",
                    "租户首页",
                    "home_overview",
                    tenantState.revision,
                    "0",
                ),
            )
            context.permissions = setOf("scada:page:home_overview:view")
            assertEquals("租户首页", pages.read("home_overview").assets.single().name)
            context.tenant = 78
            assertEquals("首页", pages.read("home_overview").assets.first().name)

            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { statement -> statement.execute(seedSql) }
            }
            source.connection.use(::assertSeed)
        }

        DatabaseRuntime.createDataSource(config).use { reopened ->
            DatabaseRuntime.migrate(reopened, config)
            reopened.connection.use(::assertSeed)
        }
    }

    @Test
    fun `已有同 code 图元时保留原身份内容且不补写历史`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("home-seed-conflict.db"))
        val seedSql = seedSql("/db/migration-sqlite/V20261115_020000__seed_home_overview_symbol.sql")
        DatabaseRuntime.createDataSource(config).use { source ->
            Flyway.configure()
                .dataSource(source)
                .locations(*config.migrationLocations.toTypedArray())
                .placeholderReplacement(false)
                .target("20261114.010000")
                .load()
                .migrate()

            val existingContent = """{"category":"既有首页","width":320,"height":200}"""
            source.connection.use { connection ->
                connection.prepareStatement(
                    """INSERT INTO iot_scada_asset(
                        id, tenant_id, code, name, kind, content, revision, create_time, update_time, deleted
                    ) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,NULL,0)""",
                ).use { statement ->
                    statement.setLong(1, 681510150000000099)
                    statement.setLong(2, 0)
                    statement.setString(3, "custom_home_overview")
                    statement.setString(4, "既有首页")
                    statement.setString(5, "SYMBOL")
                    statement.setString(6, existingContent)
                    statement.setLong(7, 1)
                    statement.executeUpdate()
                }
            }

            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { statement -> statement.execute(seedSql) }
            }
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery(
                        """SELECT id,content FROM iot_scada_asset
                           WHERE kind='SYMBOL' AND code='custom_home_overview' AND deleted=0""",
                    ).use { rows ->
                        assertEquals(true, rows.next())
                        assertEquals(681510150000000099, rows.getLong("id"))
                        assertEquals(existingContent, rows.getString("content"))
                        assertEquals(false, rows.next())
                    }
                    statement.executeQuery(
                        "SELECT count(*) FROM iot_scada_asset_change WHERE code='custom_home_overview'",
                    ).use { rows ->
                        assertEquals(true, rows.next())
                        assertEquals(0, rows.getInt(1))
                    }
                }
            }
        }
    }

    private fun assertSeed(connection: Connection) {
        connection.createStatement().use { statement ->
            statement.executeQuery(
                """SELECT id,tenant_id,code,name,kind,content,revision,deleted
                   FROM iot_scada_asset
                   WHERE kind='SYMBOL' AND code='custom_home_overview' AND deleted=0""",
            ).use { rows ->
                assertEquals(true, rows.next())
                val contentBytes = rows.getBytes("content")
                val digest = MessageDigest.getInstance("SHA-256").digest(contentBytes)
                    .joinToString("") { "%02x".format(it) }
                assertEquals(681510150000000001, rows.getLong("id"))
                assertEquals(0, rows.getLong("tenant_id"))
                assertEquals("首页概览（多文件）", rows.getString("name"))
                assertEquals("SYMBOL", rows.getString("kind"))
                assertEquals(1, rows.getLong("revision"))
                assertEquals(0, rows.getInt("deleted"))
                assertEquals(390825, contentBytes.size)
                assertEquals("9bf181c9932e00bf1fbb03efb1204e2b120259930cd09616ade9dabd85e85986", digest)

                val content = mapper.readTree(contentBytes)
                val sourcePackage = content.path("html").path("sourcePackage")
                assertEquals(1, sourcePackage.path("version").asInt())
                assertEquals("Main.vue", sourcePackage.path("entry").asString())
                assertEquals(7, sourcePackage.path("files").size())
                assertEquals("2.3.1", sourcePackage.path("npmDependencies").path("@element-plus/icons-vue").asString())
                assertEquals(false, rows.next())
            }

            statement.executeQuery(
                """SELECT id,asset_id,tenant_id,action,revision,digest,content_bytes,content_snapshot
                   FROM iot_scada_asset_change
                   WHERE code='custom_home_overview'""",
            ).use { rows ->
                assertEquals(true, rows.next())
                val snapshotBytes = rows.getBytes("content_snapshot")
                assertEquals(681510150000000002, rows.getLong("id"))
                assertEquals(681510150000000001, rows.getLong("asset_id"))
                assertEquals(0, rows.getLong("tenant_id"))
                assertEquals("CREATE", rows.getString("action"))
                assertEquals(1, rows.getLong("revision"))
                assertEquals("9bf181c9932e00bf", rows.getString("digest"))
                assertEquals(390825, rows.getInt("content_bytes"))
                assertEquals(390825, snapshotBytes.size)
                assertEquals(false, rows.next())
            }

            statement.executeQuery(
                """SELECT payload FROM iot_scada_page_release
                   WHERE tenant_id=0 AND code='home_overview' AND revision=1""",
            ).use { rows ->
                assertEquals(true, rows.next())
                val release = mapper.readTree(rows.getString("payload"))
                assertEquals("home_overview", release.path("code").asString())
                assertEquals("首页", release.path("name").asString())
                assertEquals("1", release.path("revision").asString())
                assertEquals("home_overview", release.path("screenCode").asString())
                val assets = release.path("assets")
                assertEquals(2, assets.size())
                val screen = assets.first { it.path("kind").asString() == "SCREEN" }
                val node = screen.path("content").path("scadaDrawing").path("nodes").first()
                assertEquals("home_0", node.path("id").asString())
                assertEquals("custom_home_overview", node.path("symbol").asString())
                assertEquals(3, node.path("config").path("componentProps").path("entries").size())
                val symbol = assets.first { it.path("kind").asString() == "SYMBOL" }
                assertEquals(7, symbol.path("content").path("html").path("sourcePackage").path("files").size())
                assertEquals(false, rows.next())
            }
        }
    }

    private fun sqliteConfig(path: Path): DatabaseConfig =
        DatabaseConfig("jdbc:sqlite:$path", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)

    private fun seedSql(resource: String): String = requireNotNull(javaClass.getResourceAsStream(resource))
        .bufferedReader()
        .use { it.readText() }
}
