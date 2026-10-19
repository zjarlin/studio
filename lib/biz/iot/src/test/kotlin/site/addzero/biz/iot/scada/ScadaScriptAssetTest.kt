package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

/**
 * 脚本资产：脚本从页面草稿变成项目资产，保存前必须过语法与引用守卫。
 */
class ScadaScriptAssetTest {
    @Test
    fun `脚本可保存为资产并带修订与变更历史`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val saved = store.saveResource("10", script("startup", "开机脚本", "v = 1")).assets.single { it.kind == "SCRIPT" }
            assertEquals("startup", saved.code)
            assertEquals("v = 1", saved.content["source"])
            assertEquals("1", saved.revision)

            // 改源码：修订递增，历史留痕。
            val updated = store.saveResource("10", script("startup", "开机脚本", "v = 2")
                .copy(id = saved.id, expectedRevision = saved.revision)).assets.single { it.kind == "SCRIPT" }
            assertEquals("2", updated.revision)
            assertEquals("v = 2", updated.content["source"])
            val changes = store.changes("10", saved.id, 1, 20)
            assertEquals(listOf("UPDATE", "CREATE"), changes.list.map { it.action })
            assertEquals("startup", changes.list[0].code)
        }
    }

    @Test
    fun `脚本引用的位号与函数参与引用守卫`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "level", name = "液位",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "标定",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number")))

            // 引用存在的位号与函数：保存通过。
            store.saveResource("10", script("ok", "正常脚本", "v = level\nr = Scale(2)"))

            // 悬空引用：脚本里写了不存在的位号，整批拒绝。
            val failure = assertFailsWith<ValidationException> {
                store.saveResource("10", script("bad", "坏脚本", "v = ghost + 1"))
            }
            assertTrue(failure.message.orEmpty().contains("变量不存在：ghost"), failure.message.orEmpty())
            assertTrue(store.state("10").assets.none { it.code == "bad" })
        }
    }

    @Test
    fun `非法脚本内容与非法语法都被拒绝`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            // 空源码。
            assertFailsWith<ValidationException> {
                store.saveResource("10", script("empty", "空脚本", "   "))
            }
            // 说明超长。
            assertFailsWith<ValidationException> {
                store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "long", name = "长说明",
                    kind = "SCRIPT", content = mapOf("source" to "v = 1", "description" to "x".repeat(201))))
            }
            // 语法错误：守卫生成的引用分析无法进行，保存必须拒绝。
            assertFailsWith<ValidationException> {
                store.saveResource("10", script("syntax", "语法错误", "if x then\ny = 1"))
            }
            assertTrue(store.state("10").assets.none { it.kind == "SCRIPT" })
        }
    }

    @Test
    fun `脚本随工程包导出导入并保留源码`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val script = store.saveResource("10", script("startup", "开机脚本", "v = 1 + 1")).assets.single { it.kind == "SCRIPT" }
            val bundle = store.exportBundle("10")
            val exported = bundle.assets.single { it.kind == "SCRIPT" }
            assertEquals("v = 1 + 1", exported.content["source"])

            val plan = store.planBundle("20", bundle)
            assertTrue(plan.canImport, plan.conflicts.toString())
            assertEquals(1, plan.creates)
            store.importBundle("20", bundle)
            val imported = store.state("20").assets.single { it.kind == "SCRIPT" }
            assertEquals("v = 1 + 1", imported.content["source"])
            assertNotEquals(script.id, imported.id, "跨项目重建身份，不沿用内部主键")
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("script.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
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

    private fun script(code: String, name: String, source: String) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = name, kind = "SCRIPT", content = mapOf("source" to source),
    )
}
