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
 * 工业图元库是「图元定义是数据、不是代码」的落点：图元几何由迁移分批种进
 * `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），前端只按 `code` 引用。
 *
 * 本用例只证明种子本身：身份可复现、字节可复算、内容能过生产侧的图元校验、重复执行幂等。
 * 画布把这些行画出来的证据在浏览器验收里，不在单元测试里。
 *
 * 分批：第一批（254 条）已上线并被 Flyway 校验和锁死，新增图元只能新增迁移，
 * 所以这里按批次逐条核对；「两批共存、身份区间不重叠、code 全库唯一」单独成一条用例，
 * 而不是把两批混进一个总数里 —— 混起来的话，「第二批插了 108 条」与「第一批多插了 108 条」
 * 在断言层面无法区分。
 */
class IndustrialSymbolSeedMigrationTest {
    private val mapper = ObjectMapper()

    /**
     * 一个种子批次：迁移文件、身份起点、条数、带默认设备族的条数。
     *
     * `equipmentTypes` 是防漂移的钉子：夹具被改（增删图元、改设备族）时数字会变，
     * 提醒「生成器产物要同步重跑」，而不是让测试在别处以更难读的方式失败。
     */
    private data class Batch(
        val label: String,
        val seed: String,
        val idBase: Long,
        val count: Int,
        val equipmentTypes: Int,
    ) {
        /** 本批的最小/最大资产 id：批量断言都在这个闭区间里做，避免两批互相看见。 */
        val minId: Long get() = idBase
        val maxId: Long get() = idBase + 2L * (count - 1)
    }

    /**
     * 已由修订批次 `V20261120_010000__revise_industrial_symbols.sql` 改过的图元。
     *
     * 迁移是历史、不可回改，所以「种下去的这一条有 1px 偏差 / 起名撞车」只能靠新迁移 `UPDATE` 修；
     * 修完之后，这些行的 `revision` 是 2、当前状态对应的历史是 `UPDATE`，与其余 576 条不同。
     * 这里把差异显式列出来，而不是把断言放宽成「revision >= 1」——放款就等于放弃「谁改过哪条」的追溯。
     */
    private val revisions = mapOf(
        "orp-meter" to 2,
        "multi-disc-screw-press" to 2,
    )

    private val batches = listOf(
        Batch(
            label = "batch1",
            seed = "/db/migration-sqlite/V20261117_010000__seed_industrial_symbols.sql",
            idBase = 681511170000000001L,
            count = 254,
            equipmentTypes = 159,
        ),
        Batch(
            label = "batch2",
            seed = "/db/migration-sqlite/V20261118_010000__seed_industrial_symbols_batch2.sql",
            idBase = 681511170000001001L,
            count = 108,
            equipmentTypes = 72,
        ),
        Batch(
            label = "batch3",
            seed = "/db/migration-sqlite/V20261118_020000__seed_industrial_symbols_batch3.sql",
            idBase = 681511170000002001L,
            count = 108,
            equipmentTypes = 72,
        ),
        Batch(
            label = "batch4",
            seed = "/db/migration-sqlite/V20261119_010000__seed_industrial_symbols_batch4.sql",
            idBase = 681511170000003001L,
            count = 108,
            equipmentTypes = 72,
        ),
    )
    private val count = batches.sumOf { it.count }
    private val seed = batches.first().seed

    @Test
    fun `内置图元库里各批图元身份字节与内容校验全部可复算`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols.db"))
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                batches.forEach { batch -> assertSeed(connection, batch) }
            }
        }
    }

    /**
     * 两批共存：全库条数是两批之和，每批的行数落在自己的 id 区间里且区间互不重叠。
     * 身份区间重叠会让「历史 id = 资产 + 1」的约定在两批之间撞主键；
     * code 撞车则会让后一批的幂等守卫把新图元静默丢弃（迁移成功、图元不见）。
     */
    @Test
    fun `各批图元共存且身份区间不重叠`(@TempDir directory: Path) {
        val config = sqliteConfig(directory.resolve("industrial-symbols-batches.db"))
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                assertEquals(count, connection.countBuiltinSymbols())
                batches.forEach { batch ->
                    assertEquals(
                        batch.count,
                        connection.count(
                            "SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 AND id BETWEEN ${batch.minId} AND ${batch.maxId}",
                        ),
                        "${batch.label} 的资产条数不等于夹具条数",
                    )
                }
                batches.sortedBy { it.idBase }.zipWithNext().forEach { (left, right) ->
                    assertTrue(left.maxId < right.minId, "${left.label} 与 ${right.label} 身份区间重叠")
                }
                assertEquals(
                    count,
                    connection.count(
                        "SELECT count(DISTINCT code) FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 AND code NOT LIKE 'custom\\_%' ESCAPE '\\'",
                    ),
                    "各批之间出现了重复 code",
                )
            }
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
                repeat(2) {
                    connection.createStatement().use { statement -> statement.execute(sql) }
                }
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
                    statement.setLong(1, batches.first().idBase + 9000)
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
                connection.createStatement().use { statement -> statement.execute(sql) }
                connection.createStatement().use { statement ->
                    statement.executeQuery(
                        """SELECT id,content,revision FROM iot_scada_asset
                           WHERE kind='SYMBOL' AND code='centrifugal-pump' AND deleted=0""",
                    ).use { rows ->
                        assertTrue(rows.next())
                        assertEquals(batches.first().idBase + 9000, rows.getLong("id"))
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
                // centrifugal-pump、以及两批种子成功插入的 count-1 条（同 code 那条被跳过）。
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
            // 只留项目图元；否则每次导出都白白复制几百 KB 几何，导入另一台机器还会撞只读拦截。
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
     * 逐行核对一批的身份与字节：
     * - id 由 fixture 顺序决定（`idBase + 2i`），改顺序等于改身份，这里钉死首尾两条；
     * - digest 用库里的 content 字节重算，证明「种子写的摘要」与「真正入库的内容」一致；
     * - content 必须能过生产侧 `validateSymbolContent`，否则种进去的图元根本画不出来。
     */
    private fun assertSeed(connection: Connection, batch: Batch) {
        val ids = mutableListOf<Long>()
        var equipment = 0
        val categories = mutableSetOf<String>()
        connection.createStatement().use { statement ->
            statement.executeQuery(
                // 关联「与当前状态对应的那一条历史」（`history.revision = asset.revision`），而不是
                // 按 asset_id 全 JOIN：被修订过的图元有 CREATE + UPDATE 两条历史，全 JOIN 会让同一条资产
                // 出现两行，条数断言直接翻倍，且 digest 比对会拿旧快照去对新内容。
                """SELECT asset.id,asset.tenant_id,asset.code,asset.name,asset.kind,asset.content,asset.revision,
                          asset.deleted,history.digest,history.content_bytes,history.action
                   FROM iot_scada_asset asset
                   JOIN iot_scada_asset_change history
                     ON history.asset_id = asset.id AND history.revision = asset.revision
                   WHERE asset.kind='SYMBOL' AND asset.code NOT LIKE 'custom\_%' ESCAPE '\'
                     AND asset.id BETWEEN ${batch.minId} AND ${batch.maxId}
                   ORDER BY asset.id""",
            ).use { rows ->
                while (rows.next()) {
                    val id = rows.getLong("id")
                    ids += id
                    assertEquals(0, rows.getLong("tenant_id"), "内置图元必须是 tenant 0 的全局资产")
                    assertEquals("SYMBOL", rows.getString("kind"))
                    val code = rows.getString("code")
                    // 没被修订批次动过的图元是第 1 版、历史为 CREATE；被修订过的是第 2 版、历史为 UPDATE。
                    // `expectedRevision` 与列值都用 Long：`getLong` 返回 Long，用 Int 字面量比对上
                    // `assertEquals` 会推不出类型参数而编译失败。
                    val expectedRevision = revisions[code]?.toLong() ?: 1L
                    assertEquals(expectedRevision, rows.getLong("revision"), "修订号应等于修订批次声明的值：$code")
                    assertEquals(0, rows.getInt("deleted"))
                    assertTrue(code.isNotBlank() && !code.startsWith("custom_"), "内置图元不带 custom_ 前缀：$code")
                    val name = rows.getString("name")
                    assertTrue(name.any { it in '\u4e00'..'\u9fff' }, "内置图元要有中文名：$code")
                    val contentBytes = rows.getBytes("content")
                    val digest = MessageDigest.getInstance("SHA-256").digest(contentBytes)
                        .joinToString("") { "%02x".format(it) }
                    val expectedAction = if (expectedRevision > 1) "UPDATE" else "CREATE"
                    assertEquals(
                        expectedAction,
                        rows.getString("action"),
                        "当期历史必须是 $expectedAction（修订过的图元当期历史是 UPDATE）：$code",
                    )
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
        assertEquals(batch.count, ids.size, "${batch.label} 的资产条数不等于夹具条数")
        assertEquals(batch.minId, ids.first(), "${batch.label} 首条图元身份由 fixture 顺序决定")
        assertEquals(batch.maxId, ids.last(), "${batch.label} 末条图元身份由 fixture 顺序决定")
        assertEquals(ids.sorted().distinct(), ids, "${batch.label} 资产 id 不重复且按 fixture 顺序递增")
        assertEquals(batch.equipmentTypes, equipment, "${batch.label} 设备族数量变化说明 fixture 被改过，生成器产物要同步")
        // 每批内部也要求六个分类全覆盖：只画了 3 个分类的「108 条」不是同一批交付。
        assertEquals(
            setOf("machines", "valves", "vessels", "treatment", "instruments", "pipes"),
            categories,
            "${batch.label} 的分类必须与画布协议 SYMBOL_CATEGORIES 一致",
        )
    }

    private fun assertSeedSummary(connection: Connection) {
        assertEquals(count, connection.countBuiltinSymbols())
        assertEquals(
            count,
            connection.count("SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\' AND tenant_id=0"),
        )
        // 一条资产配一条 CREATE 历史：历史是图库的追溯链，缺了就没法回滚到内置版本。
        // 修订批次只**追加** UPDATE 历史，不删 CREATE，所以 CREATE 条数恒等于资产条数。
        assertEquals(
            count,
            connection.count(
                "SELECT count(*) FROM iot_scada_asset_change WHERE kind='SYMBOL' AND action='CREATE' AND code NOT LIKE 'custom\\_%' ESCAPE '\\'",
            ),
        )
        // 修订历史：每条被修订的图元恰好一条 UPDATE，修订号 2，且带上修订后的快照。
        assertEquals(
            revisions.size,
            connection.count(
                "SELECT count(*) FROM iot_scada_asset_change WHERE kind='SYMBOL' AND action='UPDATE' AND revision=2 AND code NOT LIKE 'custom\\_%' ESCAPE '\\'",
            ),
            "修订批次应只追加 ${revisions.size} 条 UPDATE 历史",
        )
        assertEquals(
            revisions.size,
            connection.count(
                // 必须再排掉 `custom_*`：业务自己生成的项目图元也会有「UPDATE 历史 + 快照 = 当前内容」，
                // 不过滤时这条断言在真实库上数出 10 条（2 条内置修订 + 8 条业务改动），只在全新库上才恰好等于 2。
                "SELECT count(*) FROM iot_scada_asset_change history JOIN iot_scada_asset asset ON asset.id = history.asset_id "
                    + "WHERE history.kind='SYMBOL' AND history.action='UPDATE' AND history.content_snapshot IS NOT NULL "
                    + "AND history.content_snapshot = asset.content "
                    + "AND history.code NOT LIKE 'custom\\_%' ESCAPE '\\'",
            ),
            "修订历史的快照必须等于修订后的资产内容",
        )
        // 内置图元整体仍是「一条资产一条当期历史」：当期历史的条数等于资产条数。
        assertEquals(
            count,
            connection.count(
                """SELECT count(*) FROM iot_scada_asset asset
                   JOIN iot_scada_asset_change history
                     ON history.asset_id = asset.id AND history.revision = asset.revision
                   WHERE asset.kind='SYMBOL' AND asset.code NOT LIKE 'custom\_%' ESCAPE '\'""",
            ),
            "每条内置图元都要有且只有一条与当前修订号对应的历史",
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
        // 触发器会把图元同步成 iot_node：种入 count 条就应该有 count 个图元节点，且都不在回收站。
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

    /** 内置图元（迁移提供、非 custom_ 前缀、未删除）总数。 */
    private fun Connection.countBuiltinSymbols(): Int =
        count("SELECT count(*) FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\' AND deleted=0")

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
