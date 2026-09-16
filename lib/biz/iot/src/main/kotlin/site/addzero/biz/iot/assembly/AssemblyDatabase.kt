package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import java.sql.Connection
import java.sql.ResultSet
import java.util.UUID

@Single
class AssemblyDatabase(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    val mapper: ObjectMapper = assemblyMapper
    internal val tenantId get() = context.current.visitTenantId
    internal fun <T> read(block: (Connection) -> T): T = source.connection.use(block)
    internal fun <T> transaction(block: (Connection) -> T): T = source.connection.use { connection ->
        connection.autoCommit = false
        try {
            val result = block(connection)
            connection.commit()
            result
        } catch (error: Throwable) {
            connection.rollback()
            throw error
        }
    }

    internal suspend fun <T> operationTransaction(block: suspend (Connection) -> T): T = source.connection.use { connection ->
        connection.autoCommit = false
        try {
            val result = block(connection)
            connection.commit()
            result
        } catch (error: Throwable) {
            connection.rollback()
            throw error
        }
    }

    internal fun owner(connection: Connection, owner: AssemblyOwner, lock: Boolean = false): UUID {
        val sourceTable = when (owner.kind) { AssemblyKind.DEVICE -> "iot_device"; AssemblyKind.PRODUCT -> "iot_product" }
        val sourceId = owner.id.toLongOrNull() ?: throw ValidationException("产品或设备标识不合法")
        if (connection.rows("SELECT id FROM $sourceTable WHERE id = ? AND deleted = 0", sourceId) { it.getLong(1) }.isEmpty())
            throw ValidationException("产品或设备不存在")
        val node = connection.rows("SELECT id FROM iot_node WHERE source_type = ? AND source_id = ? AND archived = false AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            sourceTable, sourceId, tenantId) { it.uuid("id") }.singleOrNull()
            ?: throw ValidationException("资产尚未建立图身份或无权访问")
        if (lock) connection.rows("SELECT id FROM iot_node WHERE id = ? FOR UPDATE", node) { it.uuid("id") }
        return node
    }

    internal fun authorize(connection: Connection, id: UUID, kind: String? = null) {
        val found = connection.rows("SELECT kind FROM iot_node WHERE id = ? AND archived = false AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)", id, tenantId) { it.getString(1) }.singleOrNull()
        if (found == null || (kind != null && found != kind)) throw ValidationException("关联资源不存在或无权访问")
    }

    internal fun node(connection: Connection, kind: String, owner: UUID? = null): UUID {
        val tenant = if (owner == null) tenantId else connection.rows("SELECT tenant_id FROM iot_node WHERE id = ?", owner) { it.getObject(1) as Long? }.single()
        return connection.rows("INSERT INTO iot_node(kind, tenant_id) VALUES (?, ?) RETURNING id", kind, tenant) { it.uuid("id") }.single()
    }
}

internal fun <T> Connection.rows(sql: String, vararg values: Any?, map: (ResultSet) -> T): List<T> = prepareStatement(sql).use { statement ->
    values.forEachIndexed { index, value -> statement.setObject(index + 1, value) }
    statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
}

internal fun Connection.execute(sql: String, vararg values: Any?): Int = prepareStatement(sql).use { statement ->
    values.forEachIndexed { index, value -> statement.setObject(index + 1, value) }
    statement.executeUpdate()
}

internal fun ResultSet.uuid(column: String): UUID = getObject(column, UUID::class.java)
internal fun String.nodeId(): UUID = try { UUID.fromString(this) } catch (_: IllegalArgumentException) { throw ValidationException("资源标识不合法") }
internal fun Connection.target(owner: UUID, relation: String): UUID? = rows("SELECT to_node_id FROM iot_node_link WHERE from_node_id = ? AND relation = ?", owner, relation) { it.uuid("to_node_id") }.singleOrNull()
internal fun Connection.link(from: UUID, to: UUID, relation: String, slot: String = "") {
    execute("INSERT INTO iot_node_link(from_node_id, to_node_id, relation, slot) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", from, to, relation, slot)
}
