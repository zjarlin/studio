package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.ThingDocumentKind
import site.addzero.iot.model.ThingModels
import site.addzero.iot.model.ThingReferences
import site.addzero.platform.core.ValidationException
import java.sql.Connection
import java.security.MessageDigest
import java.util.UUID

@Single
class ModelDocumentStore(private val database: AssemblyDatabase) {
    fun list(): List<ModelDocumentView> = database.read { connection ->
        connection.rows("""SELECT m.* FROM iot_model_document m JOIN iot_node n ON n.id=m.id
            WHERE n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
            ORDER BY m.title,m.version DESC LIMIT 1000""", database.tenantId, map = ::modelRow)
    }

    fun publish(input: ModelPublishInput): ModelDocumentView = database.transaction { connection ->
        require(input.key.matches(Regex("[A-Za-z_][A-Za-z0-9_.-]{0,127}"))) { "模型键格式不合法" }
        val definition = ThingReferences.resolve(input.document) { uri ->
            connection.rows("""SELECT m.document::text FROM iot_model_document m JOIN iot_node n ON n.id=m.id
                WHERE m.document->>'id'=? AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)""", uri, database.tenantId) { it.getString(1) }.singleOrNull()
        }
        require(definition.kind == ThingDocumentKind.MODEL) { "模型库接收 Thing Model，设备 TD 由装配导出" }
        connection.rows("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", "iot.model:${database.tenantId}:${input.key}") { Unit }
        val version = connection.rows("""SELECT COALESCE(MAX(m.version),0)+1 FROM iot_model_document m JOIN iot_node n ON n.id=m.id
            WHERE m.model_key=? AND n.tenant_id IS NOT DISTINCT FROM ?""", input.key, database.tenantId) { it.getInt(1) }.single()
        val id = database.node(connection, "MODEL")
        val document = database.mapper.readTree(definition.document) as tools.jackson.databind.node.ObjectNode
        document.put("id", "urn:iot:model:$id")
        val normalized = ThingModels.parse(document.toString())
        connection.execute("INSERT INTO iot_model_document(id,model_key,version,title,document,digest) VALUES (?,?,?,?,?::jsonb,?)",
            id, input.key, version, normalized.title, normalized.document, digest(normalized.document))
        get(connection, id)
    }

    internal fun get(connection: Connection, id: UUID, authorize: Boolean = true): ModelDocumentView {
        if (authorize) database.authorize(connection, id, "MODEL")
        return connection.rows("SELECT * FROM iot_model_document WHERE id=?", id, map = ::modelRow).singleOrNull()
            ?: throw ValidationException("物模型版本不存在")
    }
}

private fun modelRow(row: java.sql.ResultSet) = ModelDocumentView(row.uuid("id").toString(), row.getString("model_key"), row.getInt("version"), row.getString("title"), row.getString("document"))
internal fun digest(value: String): String = MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }
