package site.addzero.biz.iot.simulation

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*

data class SimulatorLinkInput(val owner: AssemblyOwner, val connectionId: String, val simulatorId: String, val expectedRevision: String)
data class SimulatorLinkView(val connectionId: String, val simulatorId: String, val name: String)

@Single
class SimulatorLinks(private val database: AssemblyDatabase, private val reader: AssemblyReader, private val store: SimulatorStore) {
    fun list(owner: AssemblyOwner): List<SimulatorLinkView> = database.read { connection ->
        val node = database.owner(connection, owner)
        connection.rows("""SELECT l.connection_id,l.simulator_id,s.name FROM iot_simulator_link l JOIN iot_simulator s ON s.id=l.simulator_id
            WHERE l.owner_id=? AND s.deleted=0 AND s.tenant_id IS NOT DISTINCT FROM ?""", node, database.tenantId) {
            SimulatorLinkView(it.getLong("connection_id").toString(), it.getLong("simulator_id").toString(), it.getString("name"))
        }
    }
    fun bind(input: SimulatorLinkInput): List<SimulatorLinkView> {
        val view = reader.get(input.owner)
        require(view.revision == input.expectedRevision) { "装配已修改，请重新加载" }
        val target = requireNotNull(view.configuration.connections.find { it.id == input.connectionId }) { "连接不属于当前装配" }
        val simulatorId = input.simulatorId.toLong()
        val configuration = requireNotNull(store.configuration(simulatorId).configuration) { "请先保存模拟配置" }
        require(configuration.protocol == target.protocolCode) { "模拟协议必须与连接相同" }
        database.transaction { connection ->
            val node = database.owner(connection, input.owner, true)
            val revision = connection.rows("SELECT revision FROM iot_assembly_state WHERE owner_id=?", node) { it.getLong(1).toString() }.singleOrNull() ?: "0"
            require(revision == input.expectedRevision) { "装配已修改，请重新加载" }
            store.authorize(connection, simulatorId, true)
            val protocol = connection.rows("SELECT configuration->>'protocol' FROM iot_simulator_configuration WHERE simulator_id=?", simulatorId) { it.getString(1) }.singleOrNull()
            require(protocol == target.protocolCode) { "模拟配置已变化，请重新选择" }
            connection.execute("""INSERT INTO iot_simulator_link(owner_id,connection_id,simulator_id) VALUES (?,?,?)
                ON CONFLICT(owner_id,connection_id) DO UPDATE SET simulator_id=excluded.simulator_id""", node, input.connectionId.nodeId(), simulatorId)
        }
        return list(input.owner)
    }
}
