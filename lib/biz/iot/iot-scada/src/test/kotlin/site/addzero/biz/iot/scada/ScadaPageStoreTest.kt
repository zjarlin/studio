package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.assembly.rows
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

class ScadaPageStoreTest {
    @Test
    fun `发布快照只选择入口依赖且拒绝缺失引用`() {
        val variable = ScadaAsset("10", "level", "液位", "VARIABLE", "1", emptyMap())
        val symbol = ScadaAsset("20", "custom_card", "卡片", "SYMBOL", "1", emptyMap())
        val screen = ScadaAsset("30", "process", "工艺", "SCREEN", "1", mapOf(
            "scadaDrawing" to mapOf("nodes" to listOf(mapOf(
                "id" to "card", "symbol" to symbol.code,
                "binding" to mapOf("variableId" to variable.id),
            ))),
        ))
        val unrelated = symbol.copy(id = "21", code = "custom_unused", content = mapOf("source" to "x".repeat(100_000)))
        val state = ScadaAssetState(true, "4", listOf(screen, variable, symbol, unrelated), emptyMap())
        assertEquals(setOf("10", "20", "30"), pageAssets(state, "process").map { it.id }.toSet())
        assertFailsWith<NotFoundException> { pageAssets(state, "missing") }
        assertFailsWith<ValidationException> { pageAssets(state.copy(assets = listOf(screen, variable)), "process") }
        assertFailsWith<ValidationException> { pageAssets(state.copy(assets = listOf(screen, symbol)), "process") }
    }

    /**
     * 内置图元曾经写在前端代码里，历史发布快照只带了项目图元。
     * 图元改由迁移种入数据库后，读取旧快照必须按引用从库里补齐，否则老页面直接画不出来。
     *
     * 这里不清理种子（不能走 [migrateScadaTestDatabase]），要的就是真实内置图元目录。
     */
    @Test
    fun `读取历史快照时按引用补齐缺失的内置图元且不改写已存内容`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("enrich.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            val store = ScadaAssetStore(database, context)
            val pages = ScadaPageStore(database, context, store)

            // 旧快照：图纸引用内置图元，但 assets 里只有 SCREEN（这就是本文档要修的历史形态）。
            fun legacy(code: String, nodes: List<Map<String, Any?>>) {
                database.transaction { connection ->
                    val entry = ScadaAsset("legacy-screen", "legacy_screen", "旧图纸", "SCREEN", "1",
                        mapOf("scadaDrawing" to mapOf("nodes" to nodes)))
                    val release = ScadaPageRelease(code, "历史页面", "1", "legacy_screen", "1", 1, listOf(entry))
                    connection.execute(
                        "INSERT INTO iot_scada_page_release(tenant_id,code,revision,name,screen_code,published_at,payload) VALUES (?,?,?,?,?,?,?)",
                        context.tenant, code, 1L, release.name, release.screenCode, release.publishedAt,
                        database.mapper.writeValueAsString(release),
                    )
                }
            }

            context.permissions = setOf("scada:engineering:access")
            legacy("legacy_page", listOf(mapOf("id" to "pump", "symbol" to "centrifugal-pump")))
            val enriched = pages.read("legacy_page")
            assertEquals(2, enriched.assets.size, "缺失的内置图元必须补进返回快照")
            val symbol = enriched.assets.single { it.kind == "SYMBOL" }
            assertEquals("centrifugal-pump", symbol.code)
            assertTrue(symbol.content.containsKey("parts"), "补进来的是数据库里的真实图元定义，不是占位")
            // 发布不可变：库里存的 payload 仍是原样，补齐只发生在读路径。
            database.read { connection ->
                val payload = connection.rows(
                    "SELECT payload FROM iot_scada_page_release WHERE tenant_id=? AND code='legacy_page'",
                    context.tenant,
                ) { it.getString(1) }.single()
                assertEquals(1, database.mapper.readValue(payload, ScadaPageRelease::class.java).assets.size)
            }

            // 内联了固定版本（symbolSnapshot）的节点不参与补齐，也不该被库里新版本顶掉。
            val snapshot = mapOf("code" to "centrifugal-pump", "name" to "固定版本", "category" to "machines",
                "width" to 64, "height" to 64, "parts" to listOf(mapOf("id" to "body", "d" to "M0 0H8V8Z",
                    "fill" to "none", "stroke" to "outline", "strokeWidth" to 1)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(), "assetVersion" to mapOf("id" to "9", "revision" to 1))
            legacy("pinned_page", listOf(mapOf("id" to "pump", "symbol" to "centrifugal-pump", "symbolSnapshot" to snapshot)))
            val pinned = pages.read("pinned_page")
            assertEquals(1, pinned.assets.size, "内联快照的图元不算缺失引用")

            // 引用既不在库里、也没有内联快照：不静默补空，保持原样返回（前端要能明确报缺图元）。
            legacy("unknown_page", listOf(mapOf("id" to "x", "symbol" to "custom_missing")))
            assertEquals(1, pages.read("unknown_page").assets.size)
        }
    }

    @Test
    fun `SQLite发布回滚权限冲突与连接重开`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("pages.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            verifyPagePublication(database, context, ScadaAssetStore(database, context))
            verifyPageResolution(database, context)
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            val pages = ScadaPageStore(database, context, ScadaAssetStore(database, context))
            assertEquals("3", pages.read("publication_test").revision)
            assertEquals("第一版", pages.read("publication_test").assets.single().name)
        }
    }
}

/** 解析只依赖发布表；两种方言共用历史、入口身份、权限及全局覆盖断言。 */
internal fun verifyPageResolution(database: AssemblyDatabase, context: ScadaTestContext) {
    val originalTenant = context.tenant
    val originalPermissions = context.permissions
    val pages = ScadaPageStore(database, context, ScadaAssetStore(database, context))
    fun seed(code: String, screen: String, assetId: String, tenantId: Long = originalTenant) {
        database.transaction { connection ->
            val revision = connection.rows(
                "SELECT COALESCE(MAX(revision),0)+1 FROM iot_scada_page_release WHERE tenant_id=? AND code=?", tenantId, code,
            ) { it.getLong(1) }.single()
            val entry = ScadaAsset(assetId, screen, "入口", "SCREEN", "1", emptyMap())
            val dependency = entry.copy(id = "resolve-symbol-id", code = "resolve_symbol", kind = "SYMBOL")
            val release = ScadaPageRelease(code, "解析示例", revision.toString(), screen, "1", 1, listOf(entry, dependency))
            connection.execute(
                "INSERT INTO iot_scada_page_release(tenant_id,code,revision,name,screen_code,published_at,payload) VALUES (?,?,?,?,?,?,?)",
                tenantId, code, revision, release.name, screen, release.publishedAt, database.mapper.writeValueAsString(release),
            )
        }
    }
    try {
        context.permissions = setOf("scada:engineering:access")
        seed("resolve_page", "resolve_old", "resolve-old-id")
        seed("resolve_page", "resolve_current", "resolve-current-id")
        assertEquals("UNAVAILABLE", pages.resolve("resolve_old").status)
        assertEquals("UNAVAILABLE", pages.resolve("resolve-old-id").status)
        assertEquals("UNAVAILABLE", pages.resolve("resolve-symbol-id").status)
        val target = pages.resolve("resolve_current")
        assertEquals("RESOLVED", target.status)
        assertEquals("resolve_page", target.target?.code)
        assertEquals("2", target.target?.revision)
        assertEquals(target, pages.resolve("resolve-current-id"))
        assertEquals("UNAVAILABLE", pages.resolve("resolve_missing").status)
        assertFailsWith<ValidationException> { pages.resolve("") }
        assertFailsWith<ValidationException> { pages.resolve("x".repeat(161)) }

        seed("resolve_duplicate", "resolve_current", "resolve-current-id")
        assertEquals(ScadaPageResolution("AMBIGUOUS"), pages.resolve("resolve_current"))
        context.permissions = setOf("scada:page:resolve_page:view")
        assertEquals(target, pages.resolve("resolve_current"))
        context.permissions = emptySet()
        assertEquals(ScadaPageResolution("UNAVAILABLE"), pages.resolve("resolve_current"))
        context.permissions = setOf("*:*")
        context.tenant = originalTenant + 200
        assertEquals(ScadaPageResolution("UNAVAILABLE"), pages.resolve("resolve_current"))
        context.tenant = originalTenant

        // 全局默认页仅在租户没有同 code 发布时回退；被覆盖的全局入口不能复活。
        seed("home_overview", "resolve_global", "resolve-global-id", 0L)
        assertEquals("home_overview", pages.resolve("resolve_global").target?.code)
        seed("home_overview", "resolve_local", "resolve-local-id")
        assertEquals(ScadaPageResolution("UNAVAILABLE"), pages.resolve("resolve_global"))
        assertEquals("home_overview", pages.resolve("resolve_local").target?.code)
        seed("resolve_private_global", "resolve_private_global", "resolve-private-id", 0L)
        assertEquals(ScadaPageResolution("UNAVAILABLE"), pages.resolve("resolve_private_global"))
    } finally {
        context.tenant = originalTenant
        context.permissions = originalPermissions
    }
}

/** 两种真实数据库复用同一份发布行为断言；调用方负责隔离库和迁移。 */
internal fun verifyPagePublication(database: AssemblyDatabase, context: ScadaTestContext, assets: ScadaAssetStore) {
    val originalTenant = context.tenant
    val pages = ScadaPageStore(database, context, assets)
    fun save(name: String): ScadaAssetState = assets.saveDrawings(ScadaDrawingSave(
        assets.state().revision,
        listOf(mapOf("id" to "publication_screen", "name" to name, "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))),
        emptyMap(),
    ))
    val saved = save("第一版")
    val input = ScadaPagePublish("publication_test", "示例页面", "publication_screen", saved.revision, "0")
    val first = pages.publish(input)
    assertEquals("1", first.revision)
    assertEquals(listOf("publication_screen"), first.assets.map { it.code })
    assertEquals(409, assertFailsWith<BusinessException> { pages.publish(input) }.code)
    val draft = save("第二版")
    assertEquals(first, pages.read(input.code))
    assertEquals(409, assertFailsWith<BusinessException> { pages.publish(input.copy(expectedRevision = "1")) }.code)
    assertEquals(1, pages.history(input.code).size)
    val second = pages.publish(input.copy(expectedStateRevision = draft.revision, expectedRevision = "1"))
    assertEquals("第二版", second.assets.single().name)
    val rollback = pages.rollback(input.code, ScadaPageRollback("1", "2"))
    assertEquals("3", rollback.revision)
    assertEquals(first.assets, rollback.assets)
    assertEquals(draft, assets.state())
    assertEquals(409, assertFailsWith<BusinessException> { pages.rollback(input.code, ScadaPageRollback("1", "2")) }.code)
    assertFailsWith<NotFoundException> { pages.rollback(input.code, ScadaPageRollback("99", "3")) }
    assertEquals(listOf("3", "2", "1"), pages.history(input.code).map { it.revision })
    context.permissions = setOf("scada:page:${input.code}:view")
    assertEquals(rollback, pages.read(input.code))
    assertFailsWith<AuthorizationException> { pages.read("other_page") }
    assertFailsWith<AuthorizationException> { pages.publish(input) }
    assertFailsWith<AuthorizationException> { pages.history(input.code) }
    assertFailsWith<AuthorizationException> { pages.rollback(input.code, ScadaPageRollback("1", "3")) }
    context.tenant = originalTenant + 100
    assertFailsWith<NotFoundException> { pages.read(input.code) }
    context.tenant = originalTenant
    context.permissions = setOf("scada:engineering:access")
}
