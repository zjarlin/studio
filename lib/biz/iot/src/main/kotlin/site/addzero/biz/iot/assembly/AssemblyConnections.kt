package site.addzero.biz.iot.assembly

import java.sql.Connection

internal fun AssemblyDatabase.saveConnections(connection: Connection, owner: Long, values: List<ConnectionConfiguration>): Map<String, Long> {
    require(values.size <= 100) { "单个装配的连接不能超过 100 个" }
    val ids = linkedMapOf<String, Long>()
    values.forEachIndexed { index, value ->
        val localId = value.id ?: "draft:connection:$index"
        require(localId !in ids) { "连接标识不能重复" }
        require(value.name.isNotBlank() && value.name.length <= 255) { "连接名称不合法" }
        require(value.timeoutMillis in 500..60_000 && value.intervalMillis in 1000..86_400_000) { "连接时间参数不合法" }
        val existing = value.id?.takeUnless { it.startsWith("draft:") }?.nodeId()
        val id = existing?.also { authorize(connection, it, "CONNECTION") } ?: node(connection, "CONNECTION", owner)
        val changed = connection.execute("""INSERT INTO iot_connection(id,name,driver_id,protocol_code,connection_string,timeout_millis,interval_millis,enabled)
            VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,driver_id=EXCLUDED.driver_id,
            protocol_code=EXCLUDED.protocol_code,connection_string=EXCLUDED.connection_string,timeout_millis=EXCLUDED.timeout_millis,
            interval_millis=EXCLUDED.interval_millis,enabled=EXCLUDED.enabled,updated_at=${connection.nowSql}
            WHERE (iot_connection.name,iot_connection.driver_id,iot_connection.protocol_code,iot_connection.connection_string,
                iot_connection.timeout_millis,iot_connection.interval_millis,iot_connection.enabled)
            IS DISTINCT FROM (EXCLUDED.name,EXCLUDED.driver_id,EXCLUDED.protocol_code,EXCLUDED.connection_string,
                EXCLUDED.timeout_millis,EXCLUDED.interval_millis,EXCLUDED.enabled)""",
            id, value.name, value.driverId, value.protocolCode, value.connectionString, value.timeoutMillis, value.intervalMillis, value.enabled)
        if (changed > 0) connection.execute("""UPDATE iot_assembly_state SET revision=revision+1,updated_at=${connection.nowSql}
            WHERE owner_id<>? AND owner_id IN (SELECT from_node_id FROM base_node_relation WHERE to_node_id=? AND relation='USES_CONNECTION')""", owner, id)
        ids[localId] = id
    }
    connection.execute("DELETE FROM base_node_relation WHERE from_node_id=? AND relation='USES_CONNECTION'", owner)
    ids.values.forEach { connection.link(owner, it, "USES_CONNECTION") }
    return ids
}

internal fun Connection.singleLink(owner: Long, target: Long?, relation: String) {
    execute("DELETE FROM base_node_relation WHERE from_node_id=? AND relation=?", owner, relation)
    if (target != null) link(owner, target, relation)
}
