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

    internal fun owner(connection: Connection, owner: AssemblyOwner, lock: Boolean = false): Long {
        val sourceTable = when (owner.kind) { AssemblyKind.DEVICE -> "iot_device"; AssemblyKind.PRODUCT -> "iot_product" }
        val sourceId = owner.id.toLongOrNull() ?: throw ValidationException("产品或设备标识不合法")
        if (connection.rows("SELECT id FROM $sourceTable WHERE id = ? AND deleted = 0", sourceId) { it.getLong(1) }.isEmpty())
            throw ValidationException("产品或设备不存在")
        val node = connection.rows("SELECT id FROM iot_node WHERE source_type = ? AND source_id = ? AND archived = false AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            sourceTable, sourceId, tenantId) { it.getLong("id") }.singleOrNull()
            ?: throw ValidationException("资产尚未建立图身份或无权访问")
        if (lock) connection.rows("SELECT id FROM iot_node WHERE id = ?${connection.updateLock}", node) { it.getLong("id") }
        return node
    }

    internal fun authorize(connection: Connection, id: Long, kind: String? = null) {
        val found = connection.rows("SELECT kind FROM iot_node WHERE id = ? AND archived = false AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)", id, tenantId) { it.getString(1) }.singleOrNull()
        if (found == null || (kind != null && found != kind)) throw ValidationException("关联资源不存在或无权访问")
    }

    internal fun node(connection: Connection, kind: String, owner: Long? = null): Long {
        val tenant = if (owner == null) tenantId else connection.rows("SELECT tenant_id FROM iot_node WHERE id = ?", owner) { it.nullableLong("tenant_id") }.single()
        return connection.rows("INSERT INTO iot_node(kind, tenant_id) VALUES (?, ?) RETURNING id", kind, tenant) { it.getLong("id") }.single()
    }
}

internal fun <T> Connection.rows(sql: String, vararg values: Any?, map: (ResultSet) -> T): List<T> = prepareStatement(sql).use { statement ->
    statement.bindValues(values)
    statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
}

internal fun Connection.execute(sql: String, vararg values: Any?): Int = prepareStatement(sql).use { statement ->
    statement.bindValues(values)
    statement.executeUpdate()
}

internal fun String.nodeId(): Long = toLongOrNull() ?: throw ValidationException("资源标识不合法")
internal fun Long.nodeId(): Long = this
/** 非图节点列（模拟器运行/进程租约等）仍使用 UUID。 */
internal fun ResultSet.uuid(column: String): UUID = UUID.fromString(getString(column))
internal fun String.uuid(): UUID = try { UUID.fromString(this) } catch (_: IllegalArgumentException) { throw ValidationException("资源标识不合法") }
internal fun Connection.target(owner: Long, relation: String): Long? = rows("SELECT to_node_id FROM base_node_relation WHERE from_node_id = ? AND relation = ?", owner, relation) { it.getLong("to_node_id") }.singleOrNull()
internal fun Connection.link(from: Long, to: Long, relation: String, slot: String = "", sort: Int = 0) {
    execute("""INSERT INTO base_node_relation(from_node_id, to_node_id, relation, slot, sort)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (from_node_id, to_node_id, relation, slot) DO NOTHING""", from, to, relation, slot, sort)
}
