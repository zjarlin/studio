package site.addzero.studio.metadata

import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.platform.lowcode.generator.LowcodeMetadata
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet
import java.sql.SQLException
import javax.sql.DataSource

private val POSTGRESQL_SCHEMA = Regex("[a-z_][a-z0-9_]{0,62}")
private val CONTRIBUTOR_ID = Regex("[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*")

internal class MetadataJdbcStore(
    private val dataSource: DataSource,
    val schema: String,
    val editableContributorId: String,
    /** 管理员显式放行的额外 contributor；为空时只允许编辑宿主自身。 */
    val editableContributorIds: Set<String> = emptySet(),
    val mapper: ObjectMapper = jacksonObjectMapper(),
) {
    init {
        require(POSTGRESQL_SCHEMA.matches(schema)) {
            "Studio schema 不是安全的 PostgreSQL 标识符: $schema"
        }
        require(CONTRIBUTOR_ID.matches(editableContributorId)) {
            "editableContributorId 不是合法的 contributor id: $editableContributorId"
        }
    }

    suspend fun <T> read(block: MetadataSession.() -> T): T = transaction(readOnly = true, block)

    suspend fun <T> write(block: MetadataSession.() -> T): T = transaction(readOnly = false, block)

    /** 读取管理员持久化的额外可编辑 contributor；缺少迁移时视为未授权。 */
    fun readGrantedEditorIds(connection: Connection): Set<String> =
        connection.prepareStatement("SELECT contributor_id FROM $schema.metadata_editor_grant").use { statement ->
            statement.executeQuery().use { rows ->
                buildSet {
                    while (rows.next()) {
                        add(rows.getString(1))
                    }
                }
            }
        }

    /**
     * 用给定集合整体替换管理员授权。
     * 校验 contributor 必须已注册，避免留下无法解析的悬空授权。
     */
    suspend fun replaceGrantedEditorIds(ids: Set<String>): Set<String> = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.schema = schema
            connection.autoCommit = false
            try {
                val unknown = ids - readRegisteredContributorIds(connection)
                require(unknown.isEmpty()) {
                    "未注册的 contributor: ${unknown.sorted().joinToString(", ")}"
                }
                connection.prepareStatement("DELETE FROM $schema.metadata_editor_grant").use { it.executeUpdate() }
                if (ids.isNotEmpty()) {
                    connection.prepareStatement(
                        "INSERT INTO $schema.metadata_editor_grant (contributor_id) VALUES (?)",
                    ).use { statement ->
                        ids.sorted().forEach { id ->
                            statement.setString(1, id)
                            statement.addBatch()
                        }
                        statement.executeBatch()
                    }
                }
                connection.commit()
                ids
            } catch (cause: Throwable) {
                connection.rollback()
                throw cause
            }
        }
    }

    private fun readRegisteredContributorIds(connection: Connection): Set<String> =
        connection.prepareStatement("SELECT id FROM $schema.metadata_contributor").use { statement ->
            statement.executeQuery().use { rows ->
                buildSet {
                    while (rows.next()) {
                        add(rows.getString(1))
                    }
                }
            }
        }

    /** 控制面读取管理员授权快照。 */
    suspend fun readGrantedEditorIds(): Set<String> = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.schema = schema
            readGrantedEditorIds(connection)
        }
    }

    suspend fun <T> compile(block: (LowcodeMetadata) -> T): T = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            val previousSchema = connection.schema
            connection.schema = schema
            try {
                val metadata = LowcodeMetadataDatabaseReader.readRuntime(connection)
                block(metadata)
            } finally {
                connection.schema = previousSchema
                connection.commit()
            }
        }
    }

    private suspend fun <T> transaction(
        readOnly: Boolean,
        block: MetadataSession.() -> T,
    ): T = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.isReadOnly = readOnly
            connection.autoCommit = false
            connection.transactionIsolation = if (readOnly) {
                Connection.TRANSACTION_REPEATABLE_READ
            } else {
                Connection.TRANSACTION_READ_COMMITTED
            }
            try {
                // 管理员授权持久化在元数据库里，因此每次事务都重新解析，改动即时生效。
                val sessionEditableIds = editableContributorIds + readGrantedEditorIds(connection)
                val session = MetadataSession(connection, schema, editableContributorId, sessionEditableIds, mapper)
                val result = session.block()
                connection.commit()
                result
            } catch (cause: Throwable) {
                connection.rollback()
                throw cause.toMetadataException()
            }
        }
    }
}

internal class MetadataSession(
    val connection: Connection,
    val schema: String,
    val editableContributorId: String,
    val editableContributorIds: Set<String> = emptySet(),
    val mapper: ObjectMapper,
) {
    fun requireEditableLibrary(libraryId: Long) {
        val contributorId = libraryContributor(libraryId)
            ?: notFound("Library 不存在: $libraryId")
        requireEditable(contributorId)
    }

    fun requireEditableFeature(featureId: Long): FeatureLocation {
        val location = featureLocation(featureId)
            ?: notFound("Library 功能不存在: $featureId")
        requireEditable(location.contributorId)
        return location
    }

    fun requireEditableResource(
        table: String,
        id: Long,
        displayName: String,
    ): FeatureLocation {
        val sql = """
            SELECT feature.id, feature.library_id, feature.feature_code,
                   (library.spec ->> 'packagePrefix') || '.' || feature.feature_code AS package_name,
                   definition.code AS contributor_id
            FROM $schema.$table resource
            INNER JOIN $schema.library_feature feature ON feature.id = resource.feature_id
            INNER JOIN $schema.library_definition library ON library.id = feature.library_id
            INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
            WHERE resource.id = ?
        """.trimIndent()
        val location = connection.prepareStatement(sql).use { statement ->
            statement.setLong(1, id)
            statement.executeQuery().use { rows ->
                if (rows.next()) rows.toFeatureLocation() else null
            }
        } ?: notFound("$displayName 不存在: $id")
        requireEditable(location.contributorId)
        return location
    }

    fun featureLocation(featureId: Long): FeatureLocation? {
        val sql = """
            SELECT feature.id, feature.library_id, feature.feature_code,
                   (library.spec ->> 'packagePrefix') || '.' || feature.feature_code AS package_name,
                   definition.code AS contributor_id
            FROM $schema.library_feature feature
            INNER JOIN $schema.library_definition library ON library.id = feature.library_id
            INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
            WHERE feature.id = ?
        """.trimIndent()
        return connection.prepareStatement(sql).use { statement ->
            statement.setLong(1, featureId)
            statement.executeQuery().use { rows ->
                if (rows.next()) rows.toFeatureLocation() else null
            }
        }
    }

    fun libraryContributor(libraryId: Long): String? {
        val sql = """
            SELECT definition.code
            FROM $schema.library_definition library
            INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
            WHERE library.id = ?
        """.trimIndent()
        return connection.prepareStatement(sql).use { statement ->
            statement.setLong(1, libraryId)
            statement.executeQuery().use { rows ->
                if (rows.next()) rows.getString(1) else null
            }
        }
    }

    fun requireEditable(contributorId: String) {
        if (!canEditContributor(contributorId)) {
            forbidden("只允许修改 contributor ${allowedContributorIds()}，当前资源属于 $contributorId")
        }
    }

    /** 宿主自身与管理员显式放行的 contributor 都可编辑。 */
    fun canEditContributor(contributorId: String): Boolean =
        contributorId == editableContributorId || contributorId in editableContributorIds

    fun allowedContributorIds(): String =
        (listOf(editableContributorId) + editableContributorIds).joinToString(", ")

    fun exists(sql: String, bind: PreparedStatement.() -> Unit): Boolean =
        connection.prepareStatement(sql).use { statement ->
            statement.bind()
            statement.executeQuery().use(ResultSet::next)
        }

    fun deleteById(table: String, id: Long): Boolean {
        val sql = "DELETE FROM $schema.$table WHERE id = ?"
        return connection.prepareStatement(sql).use { statement ->
            statement.setLong(1, id)
            statement.executeUpdate() == 1
        }
    }

    private fun ResultSet.toFeatureLocation(): FeatureLocation = FeatureLocation(
        featureId = getLong("id"),
        libraryId = getLong("library_id"),
        featureCode = getString("feature_code"),
        packageName = getString("package_name"),
        contributorId = getString("contributor_id"),
    )
}

internal data class FeatureLocation(
    val featureId: Long,
    val libraryId: Long,
    val featureCode: String,
    val packageName: String,
    val contributorId: String,
)

private fun Throwable.toMetadataException(): Throwable {
    if (this is MetadataRequestException) {
        return this
    }
    if (this !is SQLException) {
        return this
    }
    return when (sqlState) {
        "23503" -> MetadataRequestException(HttpStatusCode.Conflict, "元数据仍被其他资源引用")
        "23505" -> MetadataRequestException(HttpStatusCode.Conflict, "元数据唯一约束冲突")
        "23514", "22P02" -> MetadataRequestException(HttpStatusCode.BadRequest, "元数据不符合数据库约束")
        else -> this
    }
}
