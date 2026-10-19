package site.addzero.biz.iot.alarm.report

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.biz.iot.scada.ScadaAssetStore
import site.addzero.biz.iot.scada.ScadaDrawingSave
import site.addzero.biz.iot.scada.ScadaResourceSave
import site.addzero.biz.iot.scada.ScadaTestContext
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

/** 报警 → 画面图元定位：位号被哪些画面图元引用必须精确可查，且只读。 */
class AlarmTargetLocatorTest {
    @Test
    fun `按位号身份精确定位到画面与图元`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val level = store.saveResource("10", variable("level", "液位")).assets.single { it.code == "level" }
            val other = store.saveResource("10", variable("other", "压力")).assets.single { it.code == "other" }
            val locator = AlarmTargetLocator(store)
            // 画面 A 有两个图元引用液位（其中一个没有标签），画面 B 引用压力。
            val revision = store.state("10").revision
            store.saveDrawings("10", ScadaDrawingSave(revision, listOf(
                screen("view-a", "主画面", listOf(
                    node("n1", level.id, "液位"),
                    node("n2", level.id, ""),
                    node("n3", other.id, "压力"),
                )),
                screen("view-b", "备用画面", listOf(node("n1", other.id, "压力"))),
            ), emptyMap()))

            val targets = locator.locate("10", "level")
            assertEquals(2, targets.size)
            assertEquals(listOf("view-a" to "n1", "view-a" to "n2"), targets.map { it.viewId to it.nodeId })
            assertEquals(listOf("液位", ""), targets.map { it.nodeLabel })
            assertEquals(listOf("主画面", "主画面"), targets.map { it.viewName })

            // 其他位号只命中引用它的画面；未知或空标识返回空列表，不抛异常。
            assertEquals(listOf("view-a" to "n3", "view-b" to "n1"), locator.locate("10", "other").map { it.viewId to it.nodeId })
            assertEquals(emptyList(), locator.locate("10", "不存在"))
            assertEquals(emptyList(), locator.locate("10", "  "))
        }
    }

    @Test
    fun `定位是只读的且按画面与图元排序稳定`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val level = store.saveResource("10", variable("level", "液位")).assets.single { it.code == "level" }
            val revision = store.state("10").revision
            store.saveDrawings("10", ScadaDrawingSave(revision, listOf(
                screen("view-b", "乙画面", listOf(node("n2", level.id, "乙2"), node("n1", level.id, "乙1"))),
                screen("view-a", "甲画面", listOf(node("n9", level.id, "甲9"))),
            ), emptyMap()))
            val locator = AlarmTargetLocator(store)
            val before = store.state("10")
            val targets = locator.locate("10", "level")
            assertEquals(listOf("view-a" to "n9", "view-b" to "n1", "view-b" to "n2"), targets.map { it.viewId to it.nodeId })
            // 定位不写库：修订与资产完全不变。
            val after = store.state("10")
            assertEquals(before.revision, after.revision)
            assertEquals(before.assets, after.assets)
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("locator.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1)")
            }
            test(database, context, ScadaAssetStore(database, ProjectAccess(source, context), context))
        }
    }

    private fun variable(code: String, name: String) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = name, kind = "VARIABLE",
        content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1),
    )

    private fun node(id: String, variableId: String, label: String) = mapOf(
        "id" to id, "symbol" to "vertical-tank", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0,
        "label" to label, "state" to "idle",
        "binding" to mapOf("variableId" to variableId, "unit" to "m", "decimals" to 1,
            "maxAgeMillis" to 30000, "runningValue" to "", "alarmValue" to ""),
    )

    private fun screen(code: String, name: String, nodes: List<Map<String, Any?>>) = mapOf(
        "id" to code, "name" to name,
        "scadaDrawing" to mapOf("version" to 1, "width" to 1440, "height" to 900,
            "nodes" to nodes, "connections" to emptyList<Any?>()),
    )
}
