package site.addzero.biz.iot.scada

import kotlinx.coroutines.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.nio.file.Path
import kotlin.test.*

class ScadaVariableRuntimeTest {
    @Test
    fun `无页面请求时后台持续计算函数并写入历史且重启与停用状态可见`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, assets, store ->
            val variable = assets.saveResource("10", internalVariable()).assets.single()
            assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算", kind = "FUNCTION",
                content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number")))
            val computed = assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "scaled", name = "计算温度", kind = "VARIABLE",
                content = mapOf("source" to "EXPRESSION", "type" to "number", "expression" to "Scale(temperature) + 1"))).assets.single { it.code == "scaled" }
            assertEquals("DISABLED", store.view("10").status)
            store.configure("10", ScadaRuntimeConfiguration("3", true, 1000, true, 30))
            val evaluator = NodeScadaEvaluator(ScadaNodeSettings())
            val runtime = ScadaVariableRuntime(store, TelemetryQueries(database), evaluator, context)
            val job = launch { runtime.run() }
            try {
                // 等待数据库出现第二轮，而不调用页面或运行读取 API 驱动计算。
                withTimeout(10000) {
                    while (database.read { it.rows("SELECT count(*) FROM iot_scada_variable_history WHERE asset_id=?", computed.id.toLong()) { r -> r.getInt(1) }.single() } < 2) delay(100)
                }
            } finally { job.cancelAndJoin() }
            val view = store.view("10")
            assertEquals("RUNNING", view.status)
            assertEquals(41, view.values.single { it.id == computed.id }.value)
            val history = store.history("10", computed.id, System.currentTimeMillis() - 3600000, System.currentTimeMillis() + 1, 1, 20)
            assertTrue(history.list.size >= 2)
            assertTrue(history.list.all { it.quality == "GOOD" && it.value == 41 })
            val reloaded = ScadaRuntimeStore(database, assets, context).view("10")
            assertEquals(view.values, reloaded.values)
            assertEquals("STALE", store.view("10", System.currentTimeMillis() + 20000).values.first().quality)
            store.configure("10", ScadaRuntimeConfiguration(view.revision, false, 1000, true, 30))
            runtime.cycle()
            assertEquals("DISABLED", store.view("10").values.single { it.id == variable.id }.quality)
            assertTrue(store.view("10").values.all { it.value == null })
            assertEquals(history.total, store.history("10", computed.id, System.currentTimeMillis() - 3600000, System.currentTimeMillis() + 1, 1, 20).total)
        }
    }

    @Test
    fun `运行租约防重复且配置变化与停用拒绝在途结果并保护历史授权`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, context, assets, store ->
            val variable = assets.saveResource("10", internalVariable()).assets.single()
            val view = store.configure("10", ScadaRuntimeConfiguration("1", true, 1000, true, 30))
            val now = System.currentTimeMillis()
            val first = requireNotNull(store.claim("10", 1, now))
            assertNull(store.claim("10", 1, now))
            val reading = ScadaVariableReading(variable.id, variable.code, variable.name, 20, "GOOD", now)
            assets.saveResource("10", internalVariable().copy(id = variable.id, expectedRevision = "1", content = variable.content + ("value" to 21)))
            assertFalse(store.complete(first, listOf(reading), null, now + 1))
            val next = requireNotNull(store.claim("10", 1, now + 2))
            assertTrue(store.complete(next, listOf(reading.copy(value = null, quality = "BAD", message = "输入无效")), null, now + 3))
            assertFalse(store.complete(next, listOf(reading), null, now + 4))
            assertEquals("BAD", store.view("10").values.single().quality)
            val history = store.history("10", variable.id, now - 1, now + 100, 1, 1)
            assertEquals(1L, history.total)
            assertNull(history.list.single().value)
            assertEquals("输入无效", history.list.single().message)
            assertFailsWith<BusinessException> { store.configure("10", ScadaRuntimeConfiguration(view.revision, false, 1000, true, 30)) }
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { store.configure("10", ScadaRuntimeConfiguration("3", false, 1000, true, 30)) }
            assertFailsWith<AuthorizationException> { store.history("20", variable.id, now - 1, now + 100, 1, 1) }
            context.permissions = setOf("scada:engineering:access")
            val pending = requireNotNull(store.claim("10", 1, now + 2000))
            store.configure("10", ScadaRuntimeConfiguration("3", false, 1000, true, 30))
            assertFalse(store.complete(pending, listOf(reading), null, now + 2001))
        }
    }

    @Test
    fun `过期租约可接管且保留策略只清理当前项目历史`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, assets, store ->
            database.transaction { it.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES(20,'其他项目','PROJECT',CURRENT_TIMESTAMP,1)") }
            val first = assets.saveResource("10", internalVariable()).assets.single()
            val second = assets.saveResource("20", internalVariable()).assets.single()
            store.configure("10", ScadaRuntimeConfiguration("1", true, 1000, true, 1))
            store.configure("20", ScadaRuntimeConfiguration("1", true, 1000, true, 30))
            val old = System.currentTimeMillis() - 2 * 86400000L
            val lost = requireNotNull(store.claim("10", 1, old))
            val takeover = requireNotNull(store.claim("10", 1, old + 16000))
            val reading = ScadaVariableReading(first.id, first.code, first.name, 20, "GOOD", old)
            assertFalse(store.complete(lost, listOf(reading), null, old + 16001))
            assertTrue(store.complete(takeover, listOf(reading), null, old + 16001))
            val other = requireNotNull(store.claim("20", 1, old))
            assertTrue(store.complete(other, listOf(reading.copy(id = second.id)), null, old + 1))
            val now = System.currentTimeMillis()
            val current = requireNotNull(store.claim("10", 1, now))
            assertTrue(store.complete(current, listOf(reading.copy(sampledAt = now)), null, now + 1))
            assertEquals(1L, store.history("10", first.id, old - 1, now + 100, 1, 10).total)
            assertEquals(1L, store.history("20", second.id, old - 1, now + 100, 1, 10).total)
            assertEquals(old + 1, store.history("20", second.id, old - 1, now + 100, 1, 10).list.single().recordedAt)
        }
    }

    @Test
    fun `位号归档开关死区与周期只影响历史写入而不影响最新值`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, _, assets, store ->
            val temperature = assets.saveResource("10", internalVariable().copy(
                content = internalVariable().content + ("history" to mapOf("enabled" to true, "deadband" to 1.0)),
            )).assets.single()
            val muted = assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "pressure", name = "压力",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 5,
                    "history" to mapOf("enabled" to false)))).assets.single { it.code == "pressure" }
            val slow = assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "level", name = "液位",
                kind = "VARIABLE", content = mapOf("type" to "string", "source" to "INTERNAL", "value" to "运行",
                    "history" to mapOf("intervalSeconds" to 3)))).assets.single { it.code == "level" }
            store.configure("10", ScadaRuntimeConfiguration("3", true, 1000, true, 30))
            val now = System.currentTimeMillis()
            suspend fun cycle(at: Long, value: Any?, quality: String = "GOOD"): Boolean {
                val claim = requireNotNull(store.claim("10", 1, at))
                val values = listOf(
                    ScadaVariableReading(temperature.id, temperature.code, temperature.name, value, quality, at),
                    ScadaVariableReading(muted.id, muted.code, muted.name, 5, "GOOD", at),
                    ScadaVariableReading(slow.id, slow.code, slow.name, "运行", "GOOD", at),
                )
                return store.complete(claim, values, null, at)
            }
            fun recorded(id: String): Long = store.history("10", id, now - 1, now + 60000, 1, 20).total
            fun recorded(): Long = recorded(temperature.id)

            assertTrue(cycle(now, 20))
            assertEquals(1L, recorded())
            // 死区内的变化不写历史，但最新值照常刷新。
            assertTrue(cycle(now + 1000, 20.5))
            assertEquals(1L, recorded())
            assertEquals(20.5, store.view("10").values.single { it.id == temperature.id }.value)
            // 超出死区后归档新值。
            assertTrue(cycle(now + 2000, 21.8))
            assertEquals(2L, recorded())
            assertEquals(1L, recorded(slow.id))
            // 数值未变但质量变化必须归档，否则运行故障会从历史里消失。
            assertTrue(cycle(now + 3000, 21.8, "BAD"))
            assertEquals(3L, recorded())
            // 归档周期限制的是归档频率：3 秒周期内每轮采样都不写，满 3 秒才归档一次。
            assertEquals(2L, recorded(slow.id))
            assertTrue(cycle(now + 4000, 20))
            assertEquals(2L, recorded(slow.id))
            assertTrue(cycle(now + 5000, 20))
            assertEquals(2L, recorded(slow.id))
            assertTrue(cycle(now + 6000, 20))
            assertEquals(3L, recorded(slow.id))
            // 关闭归档的位号只更新最新值，不写历史。
            assertEquals(0L, recorded(muted.id))
            assertEquals(5, store.view("10").values.single { it.id == muted.id }.value)
        }
    }

    @Test
    fun `位号保留天数覆盖项目默认并按各自天数清理`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, _, assets, store ->
            val kept = assets.saveResource("10", internalVariable().copy(
                content = internalVariable().content + ("history" to mapOf("retentionDays" to 300)),
            )).assets.single()
            val trimmed = assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "pressure", name = "压力",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 5,
                    "history" to mapOf("retentionDays" to 1)))).assets.single { it.code == "pressure" }
            val defaultTag = assets.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "flow", name = "流量",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 3))).assets.single { it.code == "flow" }
            // 项目默认保留 30 天，声明了保留天数的位号按自己的天数清理。
            store.configure("10", ScadaRuntimeConfiguration("3", true, 1000, true, 30))
            val old = System.currentTimeMillis() - 5 * 86400000L
            suspend fun cycle(at: Long): Boolean {
                val claim = requireNotNull(store.claim("10", 1, at))
                val values = listOf(kept, trimmed, defaultTag).map {
                    ScadaVariableReading(it.id, it.code, it.name, 1, "GOOD", at)
                }
                return store.complete(claim, values, null, at)
            }
            fun rows(id: String, from: Long, to: Long): Long = store.history("10", id, from, to, 1, 10).total

            // 五天前三个位号各写一条历史。
            assertTrue(cycle(old))
            val now = System.currentTimeMillis()
            assertEquals(1L, rows(kept.id, old - 1000, now + 1000))
            assertEquals(1L, rows(trimmed.id, old - 1000, now + 1000))
            assertEquals(1L, rows(defaultTag.id, old - 1000, now + 1000))

            // 新的一轮按各自保留清理：300 天位号保留旧点，1 天位号丢掉旧点，未声明的位号沿用项目 30 天。
            assertTrue(cycle(now))
            val after = System.currentTimeMillis()
            assertEquals(2L, rows(kept.id, old - 1000, after + 1000))
            assertEquals(1L, rows(trimmed.id, old - 1000, after + 1000))
            assertEquals(2L, rows(defaultTag.id, old - 1000, after + 1000))
        }
    }

    @Test
    fun `位号报警限在运行期判定并随最新值持久化`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, assets, store ->
            val level = assets.saveResource("10", internalVariable().copy(
                content = internalVariable().content + ("alarm" to mapOf(
                    "level" to "ALARM", "lolo" to 0, "lo" to 10, "hi" to 90, "hihi" to 100, "deadband" to 2,
                )),
            )).assets.single()
            store.configure("10", ScadaRuntimeConfiguration("1", true, 1000, true, 30))
            val now = System.currentTimeMillis()
            suspend fun cycle(at: Long, value: Any?): ScadaVariableReading {
                val claim = requireNotNull(store.claim("10", 1, at))
                val readings = listOf(ScadaVariableReading(level.id, level.code, level.name, value, "GOOD", at))
                assertTrue(store.complete(claim, readings, null, at))
                return store.view("10").values.single()
            }

            assertEquals("NORMAL", cycle(now, 50).alarm)
            val high = cycle(now + 1000, 95)
            assertEquals("HI", high.alarm)
            assertEquals(90.0, high.alarmLimit)
            assertEquals("ALARM", high.alarmLevel)
            // 死区回差：95 → 89 仍在报警，88 才复位。
            assertEquals("HI", cycle(now + 2000, 89).alarm)
            assertEquals("NORMAL", cycle(now + 3000, 88).alarm)
            // 报警状态随最新值持久化：换一个运行存储实例读取仍能看到同一状态。
            assertEquals("HIHI", cycle(now + 4000, 120).alarm)
            val reloaded = ScadaRuntimeStore(database, assets, context).view("10").values.single()
            assertEquals("HIHI", reloaded.alarm)
            // 低低限优先于低限。
            assertEquals("LOLO", cycle(now + 5000, -1).alarm)
            // 报警产生、升级与恢复写入既有告警记录表，供告警中心查询。
            val alarms = database.read { connection ->
                connection.rows(
                    """SELECT alarm_status,alarm_level,metric_code,threshold_value,alarm_content FROM iot_fault_alarm
                        WHERE tenant_id=1 AND metric_code='temperature' AND deleted=0 ORDER BY alarm_time,id""",
                ) { row -> listOf(row.getString("alarm_status"), row.getString("alarm_level"), row.getString("metric_code"),
                    row.getString("threshold_value"), row.getString("alarm_content")) }
            }
            // 一次持续报警期间等级变化（HI → HIHI → LOLO）只维护同一条活动记录，恢复后归档：
            // 第一条是已经恢复的 HI，第二条是仍在活动、等级与限值都更新到 LOLO 的那条。
            assertEquals(2, alarms.size, alarms.toString())
            assertEquals(listOf("RECOVERED", "ALARM", "temperature", "90.0", "温度 触发 HI 报警"), alarms[0])
            assertEquals(listOf("ACTIVE", "ALARM", "temperature", "0.0", "温度 触发 LOLO 报警"), alarms[1])
        }
    }

    private suspend fun fixture(directory: Path, test: suspend (AssemblyDatabase, ScadaTestContext, ScadaAssetStore, ScadaRuntimeStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("runtime.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction {
                it.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES(10,'运行测试','PROJECT',CURRENT_TIMESTAMP,1)")
            }
            val assets = ScadaAssetStore(database, ProjectAccess(source, context), context)
            test(database, context, assets, ScadaRuntimeStore(database, assets, context))
        }
    }

    private fun internalVariable() = ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度", kind = "VARIABLE",
        content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 20))
}
