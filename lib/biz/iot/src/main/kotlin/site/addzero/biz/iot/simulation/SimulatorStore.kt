package site.addzero.biz.iot.simulation

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.iot.simulation.SimulationConfiguration
import site.addzero.platform.core.ValidationException
import java.sql.Connection
import java.util.UUID
import java.time.Instant

@Single
class SimulatorStore(private val database: AssemblyDatabase) {
    private val processId = UUID.randomUUID()
    internal fun authorize(connection: Connection, id: Long, lock: Boolean = false) {
        val suffix = if (lock) connection.updateLock else ""
        val found = connection.rows("SELECT id FROM iot_simulator WHERE id=? AND deleted=0 AND tenant_id IS NOT DISTINCT FROM ?$suffix", id, database.tenantId) { it.getLong(1) }
        if (found.isEmpty()) throw ValidationException("模拟器不存在或无权访问")
    }
    fun configuration(id: Long): SimulatorConfigurationView = database.read { connection ->
        authorize(connection, id)
        configuration(connection, id)
    }
    private fun configuration(connection: Connection, id: Long): SimulatorConfigurationView = connection.rows(
        "SELECT revision,configuration FROM iot_simulator_configuration WHERE simulator_id=?", id) {
        SimulatorConfigurationView(it.getLong("revision").toString(), database.mapper.readValue(it.getString("configuration"), SimulationConfiguration::class.java))
    }.singleOrNull() ?: SimulatorConfigurationView("0", null)

    fun save(id: Long, input: SimulatorConfigurationInput, name: String? = null): SimulatorConfigurationView = database.transaction { connection ->
        authorize(connection, id, true)
        require(configuration(connection, id).revision == input.expectedRevision) { "模拟配置已修改，请重新加载" }
        requireStopped(connection, listOf(id))
        connection.execute("""INSERT INTO iot_simulator_configuration(simulator_id,revision,configuration) VALUES (?,1,${connection.jsonParameter})
            ON CONFLICT(simulator_id) DO UPDATE SET revision=iot_simulator_configuration.revision+1,configuration=excluded.configuration,updated_at=${connection.nowSql}""",
            id, database.mapper.writeValueAsString(input.configuration))
        if (name != null) connection.execute("UPDATE iot_simulator SET name=? WHERE id=?", name, id)
        configuration(connection, id)
    }
    fun requireStopped(ids: List<Long>) = database.read { connection ->
        ids.forEach { authorize(connection, it) }
        requireStopped(connection, ids)
    }
    private fun requireStopped(connection: Connection, ids: List<Long>) {
        for (id in ids) {
            val active = connection.rows("SELECT id FROM iot_simulator_run WHERE simulator_id=? AND state='RUNNING'", id) { it.uuid("id") }
            require(active.isEmpty()) { "请先停止模拟器再修改配置或删除" }
        }
    }
    fun start(id: Long, revision: String, config: SimulationConfiguration, endpoint: String): String = database.transaction { connection ->
        authorize(connection, id, true)
        require(configuration(connection, id).revision == revision) { "配置已变化，请重新启动" }
        requireStopped(connection, listOf(id))
        connection.rows("INSERT INTO iot_simulator_run(id,simulator_id,configuration,endpoint,process_id) VALUES (?,?,${connection.jsonParameter},?,?) RETURNING id",
            UUID.randomUUID(), id, database.mapper.writeValueAsString(config), endpoint, processId) { it.uuid("id").toString() }.single()
    }
    fun stop(runId: String) = database.transaction { connection ->
        connection.execute("UPDATE iot_simulator_run SET state='STOPPED',stopped_at=${connection.nowSql} WHERE id=? AND process_id=?", runId.uuid(), processId)
    }
    fun record(runId: String, kind: String, payload: Any?) = database.transaction { connection ->
        connection.execute("INSERT INTO iot_simulator_log(run_id,kind,payload) VALUES (?,?,${connection.jsonParameter})", runId.uuid(), kind, database.mapper.writeValueAsString(payload))
    }
    fun history(id: Long): List<SimulatorRecord> = database.read { connection ->
        authorize(connection, id)
        connection.rows("""SELECT l.* FROM iot_simulator_log l JOIN iot_simulator_run r ON r.id=l.run_id
            WHERE r.simulator_id=? ORDER BY l.id DESC LIMIT 200""", id) {
            SimulatorRecord(it.getLong("id").toString(), it.getString("kind"), database.mapper.readValue(it.getString("payload"), Any::class.java), it.getTimestamp("observed_at").toInstant())
        }
    }
    fun heartbeat() = database.transaction { connection ->
        connection.execute("UPDATE iot_simulator_run SET heartbeat_at=${connection.nowSql} WHERE state='RUNNING' AND process_id=?", processId)
        connection.execute("UPDATE iot_simulator_run SET state='EXPIRED',stopped_at=${connection.nowSql} WHERE state='RUNNING' AND heartbeat_at<?", Instant.now().minusSeconds(90).utc())
    }
    fun deleted(id: Long): Boolean = database.read { connection ->
        connection.rows("SELECT id FROM iot_simulator WHERE id=? AND deleted=0", id) { it.getLong(1) }.isEmpty()
    }
}
