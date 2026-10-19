package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

/**
 * 资产变更历史：每次写入落一条追加记录（谁、何时、哪个资产、第几版），删除也留痕。
 * 历史只追加：内容再改只增加记录条数，不改历史本身。
 */
class ScadaAssetChangeTest {
    @Test
    fun `历史快照可恢复当前资产且继续生成新修订`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val created = store.saveResource("10", variable("level", "液位", 1)).assets.single()
            val firstChange = store.changes("10", created.id, 1, 10).list.single()
            val updated = store.saveResource("10", variable("level", "液位新名称", 2)
                .copy(id = created.id, expectedRevision = created.revision)).assets.single()

            val version = store.version("10", created.id, firstChange.id)
            assertEquals(created.id, version.assetId)
            assertEquals(created.name, version.name)
            assertEquals(created.content, version.content)
            assertTrue(store.changes("10", created.id, 1, 10).list.all { it.restorable })

            assertFailsWith<BusinessException> {
                store.saveResource("10", ScadaResourceSave(created.id, created.revision, version.code, version.name, version.kind, version.content))
            }
            val restored = store.saveResource("10", ScadaResourceSave(updated.id, updated.revision, version.code, version.name, version.kind, version.content))
            val current = restored.assets.single()
            assertEquals(created.id, current.id)
            assertEquals("3", current.revision)
            assertEquals(created.content, current.content)
            assertEquals(3L, store.changes("10", created.id, 1, 10).total)
            assertEquals(1, store.version("10", created.id, firstChange.id).content["value"])
        }
    }

    @Test
    fun `历史快照隔离项目租户与资产且旧记录不可恢复`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val first = store.saveResource("10", variable("level", "液位", 1)).assets.single()
            val other = store.saveResource("10", variable("pressure", "压力", 2)).assets.single { it.code == "pressure" }
            val change = store.changes("10", first.id, 1, 10).list.single()
            assertFailsWith<NotFoundException> { store.version("10", other.id, change.id) }
            assertFailsWith<NotFoundException> { store.version("20", first.id, change.id) }
            context.tenant = 2
            assertFailsWith<NotFoundException> { store.version("10", first.id, change.id) }
            context.tenant = 1

            database.transaction { connection ->
                connection.execute("UPDATE iot_scada_asset_change SET content_snapshot=NULL WHERE id=?", change.id.toLong())
            }
            assertFalse(store.changes("10", first.id, 1, 10).list.single().restorable)
            assertFailsWith<BusinessException> { store.version("10", first.id, change.id) }
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { store.saveResource("10", variable("level", "液位", 1).copy(id = first.id, expectedRevision = first.revision)) }
        }
    }

    @Test
    fun `创建更新删除各落一条记录且按时间倒序`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val created = store.saveResource("10", variable("level", "液位", 1)).assets.single { it.code == "level" }
            val afterUpdate = store.saveResource("10", variable("level", "液位（改名）", 2).copy(id = created.id, expectedRevision = created.revision))
            val updated = afterUpdate.assets.single { it.code == "level" }
            store.deleteResource("10", ScadaResourceDelete(updated.id, updated.revision))

            val page = store.changes("10", null, 1, 20)
            assertEquals(3L, page.total)
            assertEquals(listOf("DELETE", "UPDATE", "CREATE"), page.list.map { it.action })
            val delete = page.list[0]
            assertEquals("level", delete.code)
            assertEquals(created.id, delete.assetId, "同一资产的三条记录指向同一身份")
            assertEquals("3", delete.revision, "删除后是第 3 版")
            val update = page.list[1]
            assertEquals("液位（改名）", update.name)
            assertEquals("2", update.revision)
            val create = page.list[2]
            assertEquals("1", create.revision)
            assertTrue(create.changedAt.isNotBlank())
        }
    }

    @Test
    fun `内容摘要区分改名与改内容并可两两对比`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val created = store.saveResource("10", variable("level", "液位", 1)).assets.single { it.code == "level" }
            // 只改名：摘要不变（摘要只算内容），但仍是 UPDATE（名称变了）。
            val renamed = store.saveResource("10", variable("level", "液位（改名）", 1)
                .copy(id = created.id, expectedRevision = created.revision)).assets.single { it.code == "level" }
            // 改内容：摘要变化。
            store.saveResource("10", variable("level", "液位（改名）", 2)
                .copy(id = renamed.id, expectedRevision = renamed.revision))

            val history = store.changes("10", created.id, 1, 20)
            assertEquals(listOf("UPDATE", "UPDATE", "CREATE"), history.list.map { it.action })
            val contentChanged = history.list[0]
            val renamedOnly = history.list[1]
            val original = history.list[2]
            // 只改名的两版摘要相同（内容一致），改内容的那次摘要不同。
            assertEquals(renamedOnly.digest, original.digest, "只改名不应改变内容摘要")
            assertNotEquals(contentChanged.digest, renamedOnly.digest, "改内容必须改变摘要")
            // 每条都带摘要与字节数，且摘要非空、长度固定。
            assertTrue(history.list.all { !it.digest.isNullOrBlank() && it.digest.length == 16 }, history.list.map { it.digest }.toString())
            assertTrue(history.list.all { (it.contentBytes ?: 0) > 0 }, history.list.map { it.contentBytes }.toString())
        }
    }

    @Test
    fun `未变化的写入不产生记录且可按资产收窄`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val level = store.saveResource("10", variable("level", "液位", 1)).assets.single { it.code == "level" }
            val pressure = store.saveResource("10", variable("pressure", "压力", 2)).assets.single { it.code == "pressure" }
            // 内容与名称都不变：不写库、不产生历史。
            store.saveResource("10", variable("level", "液位", 1).copy(id = level.id, expectedRevision = level.revision))

            val all = store.changes("10", null, 1, 20)
            assertEquals(2L, all.total)
            assertEquals(setOf("level", "pressure"), all.list.map { it.code }.toSet())

            val onlyLevel = store.changes("10", level.id, 1, 20)
            assertEquals(1L, onlyLevel.total)
            assertEquals("level", onlyLevel.list.single().code)

            val onlyPressure = store.changes("10", pressure.id, 1, 20)
            assertEquals("pressure", onlyPressure.list.single().code)

            // 分页：每页 1 条，第 2 页是更早的那条。
            val page1 = store.changes("10", null, 1, 1)
            val page2 = store.changes("10", null, 2, 1)
            assertEquals(2L, page1.total)
            assertEquals(1, page1.list.size)
            assertEquals(1, page2.list.size)
            assertNotEquals(page1.list.single().id, page2.list.single().id)
        }
    }

    @Test
    fun `点表整批写入按行落记录且记录操作人`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val text = "标识\t名称\t类型\t来源\t值/表达式\ns1\t位号一\tnumber\t内部\t1\ns2\t位号二\tnumber\t内部\t2\n"
            store.saveVariableTable("10", ScadaTableSave(expectedRevision = "0", text = text))
            val page = store.changes("10", null, 1, 20)
            assertEquals(2L, page.total)
            assertEquals(setOf("s1", "s2"), page.list.map { it.code }.toSet())
            assertTrue(page.list.all { it.action == "CREATE" })
            // 操作人是当前登录用户（测试上下文里的 1）。
            assertTrue(page.list.all { it.operatorId == "1" }, page.list.map { it.operatorId }.toString())
        }
    }

    @Test
    fun `历史按项目与租户隔离`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            store.saveResource("10", variable("level", "液位", 1))
            assertTrue(store.changes("20", null, 1, 20).list.isEmpty())
            assertEquals(0L, store.changes("20", null, 1, 20).total)
            // 换租户看不到别人的历史。
            context.tenant = 2L
            assertEquals(0L, store.changes("10", null, 1, 20).total)
            context.tenant = 1L
            assertEquals(1L, store.changes("10", null, 1, 20).total)
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("changes.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'项目乙','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1),(20,1)")
            }
            test(database, context, ScadaAssetStore(database, ProjectAccess(source, context), context))
        }
    }

    private fun variable(code: String, name: String, value: Int) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = name, kind = "VARIABLE",
        content = mapOf("type" to "number", "source" to "INTERNAL", "value" to value),
    )
}
