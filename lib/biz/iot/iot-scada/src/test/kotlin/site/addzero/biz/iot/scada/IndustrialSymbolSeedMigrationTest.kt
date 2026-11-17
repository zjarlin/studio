package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.Connection
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * 工业图元库是「图元定义是数据、不是代码」的落点：254 条几何由迁移种进
 * `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），前端只按 `code` 引用。
 *
 * 本用例只证明种子本身：身份可复现、字节可复算、内容能过生产侧的图元校验、重复执行幂等。
 * 画布把这些行画出来的证据在浏览器验收里，不在单元测试里。
 */
class IndustrialSymbolSeedMigrationTest {
    private val mapper = ObjectMapper()
    private val seed = "/db/migration-sqlite/V20261117_010000__seed_industrial_symbols.sql"
    private val idBase = 681511170000000001L
    private val count = 254
    private val equipmentTypes = 159

    @Test
    fun `内置图元库里 254 条图元身份字节与内容校验全部可复算`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols.db"))
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use(::assertSeed)
        }
    }

    @Test
    fun `重复执行种子不新增资产也不补写历史`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols-repeat.db"))
        val sql = seedSql()
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                val before = counts(connection)
                repeat(2) { connection.createStatement().use { it.execute(sql) } }
                assertEquals(before, counts(connection))
                assertSeedSummary(connection)
            }
        }
    }

    @Test
    fun `已有同 code 图元时保留原身份与内容且不补写历史`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols-conflict.db"))
        val sql = seedSql()
        // 只迁到种子上一条，手工放一条同 code 但不同 id 的图元，模拟「库里已有同名图元」。
        DatabaseRuntime.createDataSource(config).use { source ->
            org.flywaydb.core.Flyway.configure()
                .dataSource(source)
                .locations(*config.migrationLocations.toTypedArray())
                .placeholderReplacement(false)
                .target("20261115.030000")
                .load()
                .migrate()
            val existing = """{"category":"machines","width":64,"height":64,"parts":[{"id":"p","d":"M0 0H8V8Z","fill":"none","stroke":"outline","strokeWidth":1}],"ports":[],"signals":[]}"""
            source.connection.use { connection ->
                connection.prepareStatement(
                    """INSERT INTO iot_scada_asset(id,tenant_id,code,name,kind,content,revision,create_time,update_time,deleted)
                       VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,NULL,0)""",
                ).use { statement ->
                    statement.setLong(1, idBase + 9000)
                    statement.setLong(2, 0)
                    statement.setString(3, "centrifugal-pump")
                    statement.setString(4, "既有离心泵")
                    statement.setString(5, "SYMBOL")
                    statement.setString(6, existing)
                    statement.setLong(7, 3)
                    statement.executeUpdate()
                }
            }
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { it.execute(sql) }
                connection.createStatement().use { statement ->
                    statement.executeQuery(
                        """SELECT id,content,revision FROM iot_scada_asset
                           WHERE kind='SYMBOL' AND code='centrifugal-pump' AND deleted=0""",
                    ).use { rows ->
                        assertTrue(rows.next())
                        assertEquals(idBase + 9000, rows.getLong("id"))
                        assertEquals(existing, rows.getString("content"))
                        assertEquals(3, rows.getLong("revision"))
                        assertTrue(!rows.next(), "同 code 图元不应被种子的 id 覆盖")
                    }
                    statement.executeQuery(
                        "SELECT count(*) FROM iot_scada_asset_change WHERE code='centrifugal-pump'",
                    ).use { rows ->
                        assertTrue(rows.next())
                        assertEquals(0, rows.getInt(1), "已有图元不补写历史，否则重启会撞主键")
                    }
                }
                // 库里此时有三部分 SYMBOL：迁移自带的 custom_home_overview、上面手工插入的
                // centrifugal-pump、以及本次种子成功插入的 count-1 条（同 code 那条被跳过）。
                assertEquals(
                    count + 1,
                    connection.count("SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0"),
                )
            }
        }
    }

    /**
     * 内置图元是只读的：它可以被查看、引用、复制，但不能原地改写或归档。
     * 否则升级迁移的幂等判定（按 code 判「已存在就跳过」）就再也对不上真实内容。
     */
    @Test
    fun `内置图元拒绝改写与归档且工程包不携带它们`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols-readonly.db"))
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            val store = ScadaAssetStore(database, context)

            val pump = store.symbols().single { it.code == "centrifugal-pump" }
            val payload = ScadaResourceSave(
                expectedRevision = pump.revision, code = pump.code, name = "改写后的离心泵",
                kind = "SYMBOL", content = pump.content,
            )
            assertFailsWith<ValidationException> { store.saveSymbol(payload) }
            assertFailsWith<ValidationException> {
                store.deleteResource(ScadaResourceDelete(pump.id, pump.revision), symbolsOnly = true)
            }
            // 拒绝必须是真的没写：内容、名称、修订都没动。
            val intact = store.symbols().single { it.code == "centrifugal-pump" }
            assertEquals(pump.id, intact.id)
            assertEquals(pump.revision, intact.revision)
            assertEquals(pump.name, intact.name)

            // 原生工程包导出（含 SYMBOL 的全量状态）不把内置图元塞进去，
            // 只留项目图元；否则每次导出都白白复制 284 KB 几何，导入另一台机器还会撞只读拦截。
            context.permissions = setOf("scada:engineering:access")
            store.saveSymbol(payload.copy(expectedRevision = "0", code = "custom_probe", name = "项目图元"))
            val bundle = store.exportBundle()
            // 导出只该带项目图元（custom_ 前缀）。custom_home_overview 是迁移种进库的项目级图元，
            // 它和刚保存的 custom_probe 都允许随包走；内置图元一条都不能出现。
            val exported = bundle.assets.filter { it.kind == "SYMBOL" }.map { it.code }
            assertTrue(exported.all { it.startsWith("custom_") }, "工程包不携带内置图元：$exported")
            assertTrue("custom_probe" in exported, "刚保存的项目图元必须随包导出：$exported")

            // 手工构造一个带内置图元的包：预览报冲突、提交拒绝，两条路径结论一致。
            val smuggled = bundle.copy(
                assets = bundle.assets + ScadaBundleAsset("centrifugal-pump", "离心泵", "SYMBOL", pump.content),
            )
            val plan = store.planBundle(smuggled, overwrite = true)
            assertTrue(!plan.canImport)
            assertTrue(plan.conflicts.any { it.code == "centrifugal-pump" && it.reason.contains("迁移提供") }, plan.conflicts.toString())
            assertFailsWith<ValidationException> { store.importBundle(smuggled, overwrite = true) }
        }
    }

    /**
     * 逐行核对身份与字节：
     * - id 由 fixture 顺序决定（`base + 2i`），改顺序等于改身份，这里钉死首尾两条；
     * - digest 用库里的 content 字节重算，证明「种子写的摘要」与「真正入库的内容」一致；
     * - content 必须能过生产侧 `validateSymbolContent`，否则种进去的图元根本画不出来。
     */
    private fun assertSeed(connection: Connection) {
        assertSeedSummary(connection)
        val ids = mutableListOf<Long>()
        var equipment = 0
        val categories = mutableSetOf<String>()
        connection.createStatement().use { statement ->
            statement.executeQuery(
                """SELECT asset.id,asset.tenant_id,asset.code,asset.name,asset.kind,asset.content,asset.revision,
                          asset.deleted,history.digest,history.content_bytes,history.action
                   FROM iot_scada_asset asset
                   JOIN iot_scada_asset_change history ON history.asset_id = asset.id
                   WHERE asset.kind='SYMBOL' AND asset.code NOT LIKE 'custom\_%' ESCAPE '\'
                   ORDER BY asset.id""",
            ).use { rows ->
                while (rows.next()) {
                    val id = rows.getLong("id")
                    ids += id
                    assertEquals(0, rows.getLong("tenant_id"), "内置图元必须是 tenant 0 的全局资产")
                    assertEquals("SYMBOL", rows.getString("kind"))
                    assertEquals(1, rows.getLong("revision"))
                    assertEquals(0, rows.getInt("deleted"))
                    val code = rows.getString("code")
                    assertTrue(code.isNotBlank() && !code.startsWith("custom_"), "内置图元不带 custom_ 前缀：$code")
                    val name = rows.getString("name")
                    assertTrue(name.any { it in '\u4e00'..'\u9fff' }, "内置图元要有中文名：$code")
                    val contentBytes = rows.getBytes("content")
                    val digest = MessageDigest.getInstance("SHA-256").digest(contentBytes)
                        .joinToString("") { "%02x".format(it) }
                    assertEquals("CREATE", rows.getString("action"), "每条内置图元都要带一条可追溯的 CREATE 历史：$code")
                    assertEquals(rows.getString("digest"), digest.take(16), "摘要必须由入库字节重算得出：$code")
                    assertEquals(rows.getInt("content_bytes"), contentBytes.size, "字节数必须与入库内容一致：$code")
                    val content = mapper.readValue(
                        rows.getString("content"),
                        object : TypeReference<Map<String, Any?>>() {},
                    )
                    validateSymbolContent(content)
                    categories += content["category"] as String
                    if (content.containsKey("equipmentType")) {
                        equipment++
                        assertTrue(
                            content["equipmentType"] in setOf(
                                "basin", "circular-basin", "tank", "pump", "blower", "mixer", "scraper",
                                "motor", "valve", "filter", "heat-exchanger", "cooling-tower",
                            ),
                            "默认设备族必须落在 3D 支持范围内：$code",
                        )
                    }
                }
            }
        }
        assertEquals(count, ids.size)
        assertEquals(idBase, ids.first(), "首条图元身份由 fixture 顺序决定")
        assertEquals(idBase + 2L * (count - 1), ids.last())
        assertEquals(ids.sorted().distinct(), ids, "资产 id 不重复且按 fixture 顺序递增")
        assertEquals(equipmentTypes, equipment, "设备族数量变化说明 fixture 被改过，生成器产物要同步")
        assertEquals(
            setOf("machines", "valves", "vessels", "treatment", "instruments", "pipes"),
            categories,
            "分类必须与画布协议 SYMBOL_CATEGORIES 一致",
        )
    }

    private fun assertSeedSummary(connection: Connection) {
        assertEquals(count, connection.count("SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\' AND deleted=0"))
        assertEquals(count, connection.count("SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\' AND tenant_id=0"))
        // 一条资产配一条 CREATE 历史：历史是图库的追溯链，缺了就没法回滚到内置版本。
        assertEquals(
            count,
            connection.count(
                "SELECT count(*) FROM iot_scada_asset_change WHERE kind='SYMBOL' AND action='CREATE' AND code NOT LIKE 'custom\\_%' ESCAPE '\\'",
            ),
        )
        assertEquals(
            count,
            connection.count(
                """SELECT count(*) FROM iot_scada_asset_change history
                   WHERE history.kind='SYMBOL' AND history.action='CREATE'
                     AND history.code NOT LIKE 'custom\_%' ESCAPE '\'
                     AND history.content_snapshot IS NOT NULL""",
            ),
            "历史必须带可回滚的内容快照",
        )
        // 触发器会把图元同步成 iot_node：种入 254 条就应该有 254 个图元节点，且都不在回收站。
        assertEquals(
            count,
            connection.count(
                """SELECT count(*) FROM iot_node node
                   JOIN iot_scada_asset asset ON asset.id = node.source_id
                   WHERE node.source_type='iot_scada_asset' AND node.kind='SCADA_SYMBOL'
                     AND asset.kind='SYMBOL' AND asset.code NOT LIKE 'custom\_%' ESCAPE '\' AND node.archived=0""",
            ),
        )
    }

    private fun counts(connection: Connection): Triple<Int, Int, Int> = Triple(
        connection.count("SELECT count(*) FROM iot_scada_asset"),
        connection.count("SELECT count(*) FROM iot_scada_asset_change"),
        connection.count("SELECT count(*) FROM iot_node WHERE source_type='iot_scada_asset'"),
    )

    private fun Connection.count(sql: String): Int = createStatement().use { statement ->
        statement.executeQuery(sql).use { rows ->
            assertTrue(rows.next(), "计数查询必须返回一行")
            rows.getInt(1)
        }
    }

    private fun sqliteConfig(path: Path): DatabaseConfig =
        DatabaseConfig("jdbc:sqlite:$path", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)

    private fun seedSql(): String = requireNotNull(javaClass.getResourceAsStream(seed))
        .bufferedReader()
        .use { it.readText() }
}
