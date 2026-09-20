package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import java.sql.Connection
import java.sql.ResultSet

@Single
class OperationStore(private val database: AssemblyDatabase) {
    fun history(owner: AssemblyOwner): List<DeviceOperationRecord> = database.read { connection ->
        val node = database.owner(connection, owner)
        connection.rows("SELECT * FROM iot_operation WHERE device_node_id=? ORDER BY created_at DESC LIMIT 200", node, map = ::record)
    }

    internal fun claim(view: AssemblyView, kind: String, input: DeviceOperationInput): ClaimedOperation = database.transaction { connection ->
        require(input.requestKey.length in 1..128) { "操作请求标识不能为空且不能超过 128 字符" }
        val json = database.mapper.writeValueAsString(input)
        val created = connection.execute("""INSERT INTO iot_operation(device_node_id,tenant_id,request_key,request_digest,configuration_revision,kind,interaction_key,state,input)
            VALUES (?,(SELECT tenant_id FROM iot_node WHERE id=?),?,md5(?::jsonb::text),?,?,?,'PENDING',?::jsonb)
            ON CONFLICT(device_node_id,request_key) DO NOTHING""", view.nodeId.nodeId(), view.nodeId.nodeId(), input.requestKey, json, view.revision, kind, input.key,
            database.mapper.writeValueAsString(input.value)) > 0
        val existing = connection.rows("SELECT *,request_digest=md5(?::jsonb::text) AND kind=? AS matches FROM iot_operation WHERE device_node_id=? AND request_key=?",
            json, kind, view.nodeId.nodeId(), input.requestKey) { row ->
            require(row.getBoolean("matches")) { "同一操作请求标识不能用于不同命令" }
            record(row)
        }.single()
        ClaimedOperation(existing, created)
    }

    internal fun complete(connection: Connection, id: String, state: String, result: Any?): DeviceOperationRecord {
        connection.execute("UPDATE iot_operation SET state=?,result=?::jsonb,completed_at=now() WHERE id=? AND state='PENDING'", state, database.mapper.writeValueAsString(result), id.nodeId())
        return connection.rows("SELECT * FROM iot_operation WHERE id=?", id.nodeId(), map = ::record).single()
    }

    internal fun fail(id: String, state: String, result: Any?): DeviceOperationRecord = database.transaction { complete(it, id, state, result) }

    private fun record(row: ResultSet) = DeviceOperationRecord(row.uuid("id").toString(), row.getString("request_key"), row.getString("kind"), row.getString("interaction_key"),
        row.getString("state"), row.getString("input")?.let { database.mapper.readValue(it, Any::class.java) },
        row.getString("result")?.let { database.mapper.readValue(it, Any::class.java) }, requireNotNull(row.instant("created_at")), row.instant("completed_at"))
}
