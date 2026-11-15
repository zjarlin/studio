package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.*

/** 点表读写复用租户授权、租户隔离与修订校验；预览不写库。 */
class ScadaTableStoreTest {
    @Test
    fun `点表预览只读提交整批写入且未变化项不增加修订`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val saved = store.saveResource(variable()).assets.single()
            assertEquals("1", saved.revision)
            val text = """
                # 现场点表
                标识	名称	类型	来源	值/表达式	设备	点位	有效秒数
                temperature	温度	number	内部	10
                pressure	压力	number	内部	25
                switchOn	启停	boolean	内部	true
            """.trimIndent()
            val plan = store.variableTable(ScadaTableInput(text))
            assertEquals("1", plan.revision)
            assertTrue(plan.canSave)
            assertEquals(1, plan.unchanged)
            assertEquals(2, plan.creates)
            assertEquals(0, plan.issues.size)
            assertEquals(1, store.state().assets.size)

            val state = store.saveVariableTable(ScadaTableSave(plan.revision, text))
            assertEquals("2", state.revision)
            assertEquals(3, state.assets.count { it.kind == "VARIABLE" })
            assertEquals("1", state.assets.single { it.code == "temperature" }.revision)

            val again = store.variableTable(ScadaTableInput(text))
            assertEquals(3, again.unchanged)
            assertEquals(0, again.creates)
            assertEquals(0, again.updates)
            assertEquals("2", again.revision)

            val exported = store.exportVariableTable().text
            assertEquals(VARIABLE_TABLE_HEADER, splitRow(exported.lineSequence().first(), '\t'))
            assertEquals(listOf("pressure", "switchOn", "temperature"), exported.lineSequence().drop(1).filter { it.isNotBlank() }.map { it.substringBefore('\t') }.toList())
            val reimport = store.variableTable(ScadaTableInput(exported))
            assertTrue(reimport.canSave)
            assertEquals(3, reimport.unchanged)
        }
    }

    @Test
    fun `任一行不合法时整批不落库并指出行号`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            val text = """
                标识	名称	类型	来源	值/表达式
                pressure	压力	number	内部	25
                flow	流量	number	内部	5
                broken	坏行	时间	内部	1
            """.trimIndent()
            val plan = store.variableTable(ScadaTableInput(text))
            assertFalse(plan.canSave)
            assertEquals(2, plan.rows.size)
            assertEquals(listOf(4), plan.issues.map { it.line })
            val failure = assertFailsWith<ValidationException> { store.saveVariableTable(ScadaTableSave(plan.revision, text)) }
            assertContains(failure.message.orEmpty(), "第 4 行")
            val state = store.state()
            assertTrue(state.assets.isEmpty())
            assertFalse(state.initialized)

            val stale = assertFailsWith<BusinessException> { store.saveVariableTable(ScadaTableSave("99", text)) }
            assertContains(stale.message.orEmpty(), "其他成员")
            assertTrue(store.state().assets.isEmpty())

            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { store.saveVariableTable(ScadaTableSave("0", text)) }
            assertEquals(2, store.variableTable(ScadaTableInput(text)).rows.size)
            context.permissions = setOf("scada:engineering:access")
        }
    }

    @Test
    fun `设备变量按租户归属校验并隔离租户`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val text = """
                标识	名称	类型	来源	值/表达式	设备	点位	有效秒数
                sample	设备采样	number	设备		99	temperature	30
            """.trimIndent()
            val denied = store.variableTable(ScadaTableInput(text))
            assertFalse(denied.canSave)
            assertTrue(denied.issues.any { it.message.contains("设备不属于当前租户") })
            assertFailsWith<ValidationException> { store.saveVariableTable(ScadaTableSave("0", text)) }
            assertTrue(store.state().assets.isEmpty())

            database.transaction { it.execute("INSERT INTO iot_device(id,name,node_type,tenant_id,create_time) VALUES(99,'采样设备','DEVICE',1,CURRENT_TIMESTAMP)") }
            val accepted = store.variableTable(ScadaTableInput(text))
            assertTrue(accepted.canSave)
            val state = store.saveVariableTable(ScadaTableSave(accepted.revision, text))
            val sample = state.assets.single()
            assertEquals("99", sample.content["deviceId"])
            assertEquals("temperature", sample.content["key"])
            assertEquals(30000, (sample.content["maxAgeMillis"] as Number).toInt())

            database.transaction { it.execute("INSERT INTO iot_device(id,name,node_type,tenant_id,create_time) VALUES(88,'他租户设备','DEVICE',2,CURRENT_TIMESTAMP)") }
            val foreign = store.variableTable(ScadaTableInput(text.replace("\t99\t", "\t88\t")))
            assertFalse(foreign.canSave)
            assertTrue(foreign.issues.any { it.message.contains("设备不属于当前租户") })
            assertFailsWith<ValidationException> { store.saveVariableTable(ScadaTableSave(foreign.revision, text.replace("\t99\t", "\t88\t"))) }

            context.tenant = 2
            assertTrue(store.state().assets.isEmpty())
            context.tenant = 1
            assertEquals("sample", store.state().assets.single().code)
        }
    }

    @Test
    fun `函数点表整批写入并阻止与变量重名`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(variable())
            fun row(vararg cells: String) = cells.joinToString("\t")
            val good = listOf(
                FUNCTION_TABLE_HEADER.joinToString("\t"),
                row("Scale", "换算", "x, gain", "number", "Scale = x * gain"),
            ).joinToString("\n")
            val conflict = good + "\n" + row("temperature", "与变量重名", "x", "number", "F = x")

            // 任一行与变量重名都阻止整批提交，不落库也不增加租户修订。
            val denied = store.functionTable(ScadaTableInput(conflict))
            assertFalse(denied.canSave)
            assertTrue(denied.issues.any { it.code == "temperature" })
            assertFailsWith<ValidationException> { store.saveFunctionTable(ScadaTableSave(denied.revision, conflict)) }
            assertTrue(store.state().assets.none { it.kind == "FUNCTION" })

            val accepted = store.functionTable(ScadaTableInput(good))
            assertTrue(accepted.canSave)
            val state = store.saveFunctionTable(ScadaTableSave(accepted.revision, good))
            val saved = state.assets.single { it.kind == "FUNCTION" }
            assertEquals(listOf("x", "gain"), saved.content["params"])
            assertEquals("number", saved.content["returns"])
            assertEquals(1, state.assets.count { it.kind == "VARIABLE" })

            val exported = store.exportFunctionTable().text
            assertEquals(FUNCTION_TABLE_HEADER, splitRow(exported.lineSequence().first(), '\t'))
            val reimport = store.functionTable(ScadaTableInput(exported))
            assertTrue(reimport.canSave)
            assertEquals(1, reimport.unchanged)
            assertEquals(0, reimport.creates)
        }
    }

    @Test
    fun `点表默认不删除缺失位号显式勾选后只删除未被引用者`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(variable())
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "spare", name = "备用位号",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)))
            // usedByFunction 被下面这个函数引用，勾选删除时必须保留并说明原因。
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "usedByFunction", name = "被函数引用",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 2)))
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * usedByFunction", "returns" to "number")))
            val keep = store.exportVariableTable().text
            val trimmed = keep.lines().filterNot { it.startsWith("spare\t") || it.startsWith("usedByFunction\t") }.joinToString("\n") + "\n"

            // 默认不删除：缺失的位号保持原样，也不产生删除计划。
            val passive = store.variableTable(ScadaTableInput(trimmed))
            assertEquals(0, passive.deleted)
            assertTrue(passive.rows.none { it.action == "DELETE" }, passive.rows.toString())
            store.saveVariableTable(ScadaTableSave(passive.revision, trimmed))
            assertEquals(3, store.state().assets.count { it.kind == "VARIABLE" })

            // 显式勾选后：未被引用的 spare 进入删除，被函数引用的 usedByFunction 保留并给出原因。
            val plan = store.variableTable(ScadaTableInput(trimmed, deleteMissing = true))
            assertEquals(1, plan.deleted)
            assertEquals(listOf("spare"), plan.rows.filter { it.action == "DELETE" }.map { it.code })
            assertTrue(plan.issues.any { it.code == "usedByFunction" && it.message.contains("仍被引用") }, plan.issues.toString())
            assertFalse(plan.canSave, "有引用拦截时不得整批提交")

            val allowed = keep.lines().filterNot { it.startsWith("spare\t") }.joinToString("\n") + "\n"
            val partial = store.variableTable(ScadaTableInput(allowed, deleteMissing = true))
            assertEquals(1, partial.deleted)
            assertTrue(partial.issues.none { it.code == "usedByFunction" })
            assertTrue(partial.canSave)
            val state = store.saveVariableTable(ScadaTableSave(partial.revision, allowed, deleteMissing = true))
            assertEquals(2, state.assets.count { it.kind == "VARIABLE" })
            assertTrue(state.assets.any { it.code == "usedByFunction" })
            assertTrue(state.assets.none { it.code == "spare" })
        }
    }

    @Test
    fun `函数点表显式删除只移除未被引用的函数`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number")))
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "Spare", name = "备用函数",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Spare = x + 1", "returns" to "number")))
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "computed", name = "计算位号",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "Scale(1)")))
            val keep = store.exportFunctionTable().text
            val trimmed = keep.lines().filterNot { it.startsWith("Spare\t") }.joinToString("\n") + "\n"

            val plan = store.functionTable(ScadaTableInput(trimmed, deleteMissing = true))
            assertEquals(1, plan.deleted)
            assertTrue(plan.canSave, plan.issues.toString())
            val state = store.saveFunctionTable(ScadaTableSave(plan.revision, trimmed, deleteMissing = true))
            assertTrue(state.assets.none { it.code == "Spare" })
            assertTrue(state.assets.any { it.code == "Scale" })

            // Scale 被计算位号引用：勾选删除后必须保留并说明原因。
            val dropScale = FUNCTION_TABLE_HEADER.joinToString("\t") + "\n"
            val blocked = store.functionTable(ScadaTableInput(dropScale, deleteMissing = true))
            assertEquals(0, blocked.deleted)
            assertTrue(blocked.issues.any { it.code == "Scale" && it.message.contains("仍被引用") }, blocked.issues.toString())
            assertFalse(blocked.canSave)
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("table.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            migrateScadaTestDatabase(dataSource, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(dataSource, context)
            test(database, context, ScadaAssetStore(database, context))
        }
    }

    private fun variable() = ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度", kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 10))
}
