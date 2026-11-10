package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.ThingDocumentKind
import site.addzero.iot.model.ThingModels
import site.addzero.iot.model.ThingReferences
import site.addzero.platform.core.ValidationException
import java.sql.Connection
import java.security.MessageDigest

@Single
class ModelDocumentStore(private val database: AssemblyDatabase) {
    /**
     * 组件物模型库属于租户而不是某个产品：模型在这里发布，任何产品/设备都能检索复用，
     * 所以表里没有产品外键，也不需要单独的维护菜单。
     *
     * [keyword] 为空表示不过滤，按模型键或标题模糊匹配；[latestOnly] 只返回每个模型键的
     * 最新版本，供选择器避免误选旧版本；[limit] 限制返回条数，防止全量灌进下拉。
     */
    fun list(keyword: String? = null, latestOnly: Boolean = false, limit: Int = MAX_LIST_LIMIT): List<ModelDocumentView> =
        database.read { connection ->
            val pattern = keyword?.trim()?.takeIf { it.isNotEmpty() }?.let { "%${it.lowercase()}%" }
            val conditions = mutableListOf("n.archived=false", "(n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)")
            val values = mutableListOf<Any?>(database.tenantId)
            if (pattern != null) {
                // 用 LOWER(...) LIKE 而不是 ILIKE：桌面端走 SQLite，没有 ILIKE。
                conditions += "(LOWER(m.model_key) LIKE ? OR LOWER(m.title) LIKE ?)"
                values += pattern
                values += pattern
            }
            if (latestOnly) {
                conditions += """m.version = (SELECT MAX(v.version) FROM iot_model_document v JOIN iot_node vn ON vn.id=v.id
                    WHERE v.model_key=m.model_key AND vn.archived=false
                    AND (vn.tenant_id IS NULL OR vn.tenant_id IS NOT DISTINCT FROM ?))"""
                values += database.tenantId
            }
            values += limit.coerceIn(1, MAX_LIST_LIMIT)
            connection.rows("""SELECT m.*, $MODEL_REFERENCES AS reference_count FROM iot_model_document m JOIN iot_node n ON n.id=m.id
                WHERE ${conditions.joinToString(" AND ")}
                ORDER BY m.title,m.model_key,m.version DESC LIMIT ?""", *values.toTypedArray(), map = ::modelRow)
        }

    fun publish(input: ModelPublishInput): ModelDocumentView = database.transaction { connection ->
        connection.lockAggregate("iot.assembly.graph")
        require(input.key.matches(Regex("[A-Za-z_][A-Za-z0-9_.-]{0,127}"))) { "模型键格式不合法" }
        val definition = ThingReferences.resolve(input.document) { uri ->
            connection.rows("""SELECT CAST(m.document AS TEXT) FROM iot_model_document m JOIN iot_node n ON n.id=m.id
                WHERE m.document->>'id'=? AND n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)""", uri, database.tenantId) { it.getString(1) }.singleOrNull()
        }
        require(definition.kind == ThingDocumentKind.MODEL) { "模型库接收 Thing Model，设备 TD 由装配导出" }
        connection.lockAggregate("iot.model:${database.tenantId}:${input.key}")
        val version = connection.rows("""SELECT COALESCE(MAX(m.version),0)+1 FROM iot_model_document m JOIN iot_node n ON n.id=m.id
            WHERE m.model_key=? AND n.tenant_id IS NOT DISTINCT FROM ?""", input.key, database.tenantId) { it.getInt(1) }.single()
        val id = database.node(connection, "MODEL")
        val document = database.mapper.readTree(definition.document) as tools.jackson.databind.node.ObjectNode
        document.put("id", "urn:iot:model:$id")
        val normalized = ThingModels.parse(document.toString())
        connection.execute("INSERT INTO iot_model_document(id,model_key,version,title,document,digest) VALUES (?,?,?,?,${connection.jsonParameter},?)",
            id, input.key, version, normalized.title, normalized.document, digest(normalized.document))
        get(connection, id)
    }

    /** 按资源标识读取单个物模型版本；编辑旧组件时用它取回固定版本。 */
    fun get(id: String): ModelDocumentView = database.read { connection -> get(connection, id.nodeId()) }

    internal fun get(connection: Connection, id: Long, authorize: Boolean = true): ModelDocumentView {
        if (authorize) database.authorize(connection, id, "MODEL")
        return connection.rows("SELECT m.*, $MODEL_REFERENCES AS reference_count FROM iot_model_document m WHERE id=?", id, map = ::modelRow).singleOrNull()
            ?: throw ValidationException("物模型版本不存在")
    }

    /** 归档未被引用的模型版本；与装配保存共用锁，避免校验后被并发绑定。 */
    fun delete(id: String) = database.transaction { connection ->
        connection.lockAggregate("iot.assembly.graph")
        val node = id.nodeId()
        database.authorize(connection, node, "MODEL")
        val owned = connection.rows("SELECT id FROM iot_node WHERE id=? AND tenant_id IS NOT DISTINCT FROM ?",
            node, database.tenantId) { it.getLong(1) }.isNotEmpty()
        if (!owned) throw ValidationException("共享模型只能由所属租户删除")
        val model = get(connection, node)
        if (model.referenceCount > 0) throw ValidationException("该模型版本仍被 ${model.referenceCount} 个产品、设备或组件引用，请先解除引用并保存配置")
        connection.execute("UPDATE iot_node SET archived=true WHERE id=?", node)
        Unit
    }
}

private fun modelRow(row: java.sql.ResultSet) = ModelDocumentView(row.getLong("id").toString(), row.getString("model_key"), row.getInt("version"), row.getString("title"), row.getString("document"), row.getInt("reference_count"))
fun digest(value: String): String = MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }

private const val MAX_LIST_LIMIT = 1000
private const val MODEL_REFERENCES = """(SELECT COUNT(*) FROM base_node_relation r JOIN iot_node owner ON owner.id=r.from_node_id
    WHERE r.to_node_id=m.id AND r.relation='MODEL' AND owner.archived=false)"""
