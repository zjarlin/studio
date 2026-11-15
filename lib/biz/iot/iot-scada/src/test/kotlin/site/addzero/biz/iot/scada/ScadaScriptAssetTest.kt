package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

/**
 * 脚本资产：脚本从页面草稿变成租户资产，保存前必须过语法与引用守卫。
 */
class ScadaScriptAssetTest {
    @Test
    fun `脚本可保存为资产并带修订与变更历史`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val saved = store.saveResource(script("startup", "开机脚本", "v = 1")).assets.single { it.kind == "SCRIPT" }
            assertEquals("startup", saved.code)
            assertEquals("v = 1", saved.content["source"])
            assertEquals("1", saved.revision)

            // 改源码：修订递增，历史留痕。
            val updated = store.saveResource(script("startup", "开机脚本", "v = 2")
                .copy(id = saved.id, expectedRevision = saved.revision)).assets.single { it.kind == "SCRIPT" }
            assertEquals("2", updated.revision)
            assertEquals("v = 2", updated.content["source"])
            val changes = store.changes(saved.id, 1, 20)
            assertEquals(listOf("UPDATE", "CREATE"), changes.list.map { it.action })
            assertEquals("startup", changes.list[0].code)
        }
    }

    @Test
    fun `脚本引用的位号与函数参与引用守卫`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "level", name = "液位",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)))
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "标定",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number")))

            // 引用存在的位号与函数：保存通过。
            store.saveResource(script("ok", "正常脚本", "v = level\nr = Scale(2)"))

            // 悬空引用：脚本里写了不存在的位号，整批拒绝。
            val failure = assertFailsWith<ValidationException> {
                store.saveResource(script("bad", "坏脚本", "v = ghost + 1"))
            }
            assertTrue(failure.message.orEmpty().contains("变量不存在：ghost"), failure.message.orEmpty())
            assertTrue(store.state().assets.none { it.code == "bad" })
        }
    }

    @Test
    fun `非法脚本内容与非法语法都被拒绝`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            // 空源码。
            assertFailsWith<ValidationException> {
                store.saveResource(script("empty", "空脚本", "   "))
            }
            // 说明超长。
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "long", name = "长说明",
                    kind = "SCRIPT", content = mapOf("source" to "v = 1", "description" to "x".repeat(201))))
            }
            // 语法错误：守卫生成的引用分析无法进行，保存必须拒绝。
            assertFailsWith<ValidationException> {
                store.saveResource(script("syntax", "语法错误", "if x then\ny = 1"))
            }
            assertTrue(store.state().assets.none { it.kind == "SCRIPT" })
        }
    }

    @Test
    fun `脚本随工程包导出导入并保留源码`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            val script = store.saveResource(script("startup", "开机脚本", "v = 1 + 1")).assets.single { it.kind == "SCRIPT" }
            val bundle = store.exportBundle()
            val exported = bundle.assets.single { it.kind == "SCRIPT" }
            assertEquals("v = 1 + 1", exported.content["source"])

            // 换到另一个租户导入：脚本带源码重建，内部主键不沿用。
            context.tenant = 2
            val plan = store.planBundle(bundle)
            assertTrue(plan.canImport, plan.conflicts.toString())
            assertEquals(1, plan.creates)
            store.importBundle(bundle)
            val imported = store.state().assets.single { it.kind == "SCRIPT" }
            assertEquals("v = 1 + 1", imported.content["source"])
            assertNotEquals(script.id, imported.id, "跨租户重建身份，不沿用内部主键")
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("script.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            test(database, context, ScadaAssetStore(database, context))
        }
    }

    private fun script(code: String, name: String, source: String) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = name, kind = "SCRIPT", content = mapOf("source" to source),
    )
}
