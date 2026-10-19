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
        val requestDigest = if (connection.sqlite) canonicalRequestDigest(json) else json
        val digestParameter = if (connection.sqlite) "?" else "md5(?::jsonb::text)"
        val created = connection.execute("""INSERT INTO iot_operation(device_node_id,tenant_id,request_key,request_digest,configuration_revision,kind,interaction_key,state,input)
            VALUES (?,(SELECT tenant_id FROM iot_node WHERE id=?),?,$digestParameter,?,?,?,'PENDING',${connection.jsonParameter})
            ON CONFLICT(device_node_id,request_key) DO NOTHING""", view.nodeId.nodeId(), view.nodeId.nodeId(), input.requestKey, requestDigest, view.revision, kind, input.key,
            database.mapper.writeValueAsString(input.value)) > 0
        val existing = connection.rows("SELECT *,request_digest=$digestParameter AND kind=? AS matches FROM iot_operation WHERE device_node_id=? AND request_key=?",
            requestDigest, kind, view.nodeId.nodeId(), input.requestKey) { row ->
            require(row.getBoolean("matches")) { "同一操作请求标识不能用于不同命令" }
            record(row)
        }.single()
        ClaimedOperation(existing, created)
    }

    internal fun complete(connection: Connection, id: String, state: String, result: Any?): DeviceOperationRecord {
        connection.execute("UPDATE iot_operation SET state=?,result=${connection.jsonParameter},completed_at=${connection.nowSql} WHERE id=? AND state='PENDING'", state, database.mapper.writeValueAsString(result), id.nodeId())
        return connection.rows("SELECT * FROM iot_operation WHERE id=?", id.nodeId(), map = ::record).single()
    }

    internal fun fail(id: String, state: String, result: Any?): DeviceOperationRecord = database.transaction { complete(it, id, state, result) }

    private fun record(row: ResultSet) = DeviceOperationRecord(row.getLong("id").toString(), row.getString("request_key"), row.getString("kind"), row.getString("interaction_key"),
        row.getString("state"), row.getString("input")?.let { database.mapper.readValue(it, Any::class.java) },
        row.getString("result")?.let { database.mapper.readValue(it, Any::class.java) }, requireNotNull(row.instant("created_at")), row.instant("completed_at"))
}

/** SQLite 没有 jsonb 规范化；对象键排序并规范数字，确保同一请求不受 JSON 排版影响。 */
internal fun canonicalRequestDigest(json: String): String {
    fun canonical(node: tools.jackson.databind.JsonNode): String = when {
        node.isObject -> node.properties().sortedBy { it.key }.joinToString(",", "{", "}") {
            assemblyMapper.writeValueAsString(it.key) + ":" + canonical(it.value)
        }
        node.isArray -> node.joinToString(",", "[", "]") { canonical(it) }
        node.isNumber -> node.decimalValue().stripTrailingZeros().toPlainString()
        else -> node.toString()
    }
    return digest(canonical(assemblyMapper.readTree(json)))
}
