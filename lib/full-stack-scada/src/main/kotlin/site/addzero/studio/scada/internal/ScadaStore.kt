package site.addzero.studio.scada.internal

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import site.addzero.studio.contract.PageResult
import site.addzero.studio.scada.contract.ScadaFlowListItemView
import site.addzero.studio.scada.contract.ScadaFlowView
import site.addzero.studio.scada.contract.ScadaProjectListItemView
import site.addzero.studio.scada.contract.ScadaProjectView
import site.addzero.studio.scada.contract.ScadaRunLogView
import site.addzero.studio.scada.contract.ScadaScreenDocument
import site.addzero.studio.scada.contract.ScadaScreenListItemView
import site.addzero.studio.scada.contract.ScadaScreenView
import site.addzero.studio.scada.contract.ScadaVariableView
import java.sql.Connection
import java.sql.ResultSet
import javax.sql.DataSource

internal class ScadaStore(
    private val dataSource: DataSource,
    private val schemaName: String,
) {
    init {
        require(POSTGRESQL_SCHEMA.matches(schemaName)) {
            "SCADA schema 不是安全的 PostgreSQL 标识符: $schemaName"
        }
    }

    suspend fun createProject(
        projectKey: String,
        name: String,
        description: String,
        settings: JsonElement?,
    ): ScadaProjectView = write { connection ->
        val sql = """
            INSERT INTO $schemaName.scada_project(project_key, name, description, settings)
            VALUES (?, ?, ?, CAST(? AS JSONB))
            RETURNING project_key, revision, name, description, settings, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, projectKey)
            statement.setString(2, name)
            statement.setString(3, description)
            statement.setString(4, ScadaJson.encodeElement(settings ?: JsonObject(emptyMap())))
            statement.executeQuery().use { rows ->
                check(rows.next())
                rows.toProjectView()
            }
        }
    }

    suspend fun updateProject(
        projectKey: String,
        expectedRevision: Long,
        name: String,
        description: String,
        settings: JsonElement?,
    ): ScadaProjectView = write { connection ->
        requireRevision(connection.projectRevisionRow(schemaName, projectKey), expectedRevision, "项目 $projectKey")
        val sql = """
            UPDATE $schemaName.scada_project
            SET revision = revision + 1, name = ?, description = ?, settings = CAST(? AS JSONB), updated_at = now()
            WHERE project_key = ?
            RETURNING project_key, revision, name, description, settings, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, name)
            statement.setString(2, description)
            statement.setString(3, ScadaJson.encodeElement(settings ?: JsonObject(emptyMap())))
            statement.setString(4, projectKey)
            statement.executeQuery().use { rows ->
                if (!rows.next()) scadaNotFound("SCADA 项目不存在: $projectKey")
                rows.toProjectView()
            }
        }
    }

    suspend fun project(projectKey: String): ScadaProjectView = read { connection ->
        connection.findProject(schemaName, projectKey) ?: scadaNotFound("SCADA 项目不存在: $projectKey")
    }

    suspend fun projectPage(pageNo: Int, pageSize: Int): PageResult<ScadaProjectView> = read { connection ->
        requirePage(pageNo, pageSize)
        val total = connection.count("SELECT count(*) FROM $schemaName.scada_project")
        val sql = """
            SELECT project_key, revision, name, description, settings, created_at, updated_at
            FROM $schemaName.scada_project
            ORDER BY updated_at DESC, project_key
            LIMIT ? OFFSET ?
        """.trimIndent()
        val rows = connection.prepareStatement(sql).use { statement ->
            statement.setInt(1, pageSize)
            statement.setLong(2, (pageNo - 1).toLong() * pageSize)
            statement.executeQuery().use { result -> result.readProjects() }
        }
        PageResult(rows, total, total.toPageCount(pageSize))
    }

    suspend fun deleteProject(projectKey: String) = write { connection ->
        val changed = connection.prepareStatement("DELETE FROM $schemaName.scada_project WHERE project_key = ?").use { statement ->
            statement.setString(1, projectKey)
            statement.executeUpdate() == 1
        }
        if (!changed) scadaNotFound("SCADA 项目不存在: $projectKey")
    }

    suspend fun createScreen(
        screenKey: String,
        projectKey: String,
        name: String,
        width: Int,
        height: Int,
        background: String,
        document: String,
    ): ScadaScreenView = write { connection ->
        connection.requireProject(projectKey)
        val sql = """
            INSERT INTO $schemaName.scada_screen(screen_key, project_key, name, width, height, background, document)
            VALUES (?, ?, ?, ?, ?, ?, CAST(? AS JSONB))
            RETURNING screen_key, project_key, revision, name, width, height, background, document, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, screenKey)
            statement.setString(2, projectKey)
            statement.setString(3, name)
            statement.setInt(4, width)
            statement.setInt(5, height)
            statement.setString(6, background)
            statement.setString(7, document)
            statement.executeQuery().use { rows ->
                check(rows.next())
                rows.toScreenView()
            }
        }
    }

    suspend fun updateScreen(
        screenKey: String,
        expectedRevision: Long,
        name: String,
        width: Int,
        height: Int,
        background: String,
        document: String,
    ): ScadaScreenView = write { connection ->
        requireRevision(connection.screenRevisionRow(schemaName, screenKey), expectedRevision, "画面 $screenKey")
        val sql = """
            UPDATE $schemaName.scada_screen
            SET revision = revision + 1, name = ?, width = ?, height = ?, background = ?, document = CAST(? AS JSONB), updated_at = now()
            WHERE screen_key = ?
            RETURNING screen_key, project_key, revision, name, width, height, background, document, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, name)
            statement.setInt(2, width)
            statement.setInt(3, height)
            statement.setString(4, background)
            statement.setString(5, document)
            statement.setString(6, screenKey)
            statement.executeQuery().use { rows ->
                if (!rows.next()) scadaNotFound("SCADA 画面不存在: $screenKey")
                rows.toScreenView()
            }
        }
    }

    suspend fun screen(screenKey: String): ScadaScreenView = read { connection ->
        connection.findScreen(schemaName, screenKey) ?: scadaNotFound("SCADA 画面不存在: $screenKey")
    }

    suspend fun screenPage(projectKey: String?, pageNo: Int, pageSize: Int): PageResult<ScadaScreenView> = read { connection ->
        requirePage(pageNo, pageSize)
        val where = if (projectKey.isNullOrBlank()) "" else "WHERE project_key = ?"
        val total = if (projectKey.isNullOrBlank()) {
            connection.count("SELECT count(*) FROM $schemaName.scada_screen")
        } else {
            connection.count("SELECT count(*) FROM $schemaName.scada_screen $where", projectKey)
        }
        val sql = """
            SELECT screen_key, project_key, revision, name, width, height, background, document, created_at, updated_at
            FROM $schemaName.scada_screen
            $where
            ORDER BY updated_at DESC, screen_key
            LIMIT ? OFFSET ?
        """.trimIndent()
        val rows = connection.prepareStatement(sql).use { statement ->
            var index = 1
            if (!projectKey.isNullOrBlank()) statement.setString(index++, projectKey)
            statement.setInt(index++, pageSize)
            statement.setLong(index, (pageNo - 1).toLong() * pageSize)
            statement.executeQuery().use { result -> result.readScreens() }
        }
        PageResult(rows, total, total.toPageCount(pageSize))
    }

    suspend fun deleteScreen(screenKey: String) = write { connection ->
        val changed = connection.prepareStatement("DELETE FROM $schemaName.scada_screen WHERE screen_key = ?").use { statement ->
            statement.setString(1, screenKey)
            statement.executeUpdate() == 1
        }
        if (!changed) scadaNotFound("SCADA 画面不存在: $screenKey")
    }

    suspend fun createFlow(
        flowKey: String,
        projectKey: String,
        name: String,
        enabled: Boolean,
        document: String,
    ): ScadaFlowView = write { connection ->
        connection.requireProject(projectKey)
        val sql = """
            INSERT INTO $schemaName.scada_flow(flow_key, project_key, name, enabled, document)
            VALUES (?, ?, ?, ?, CAST(? AS JSONB))
            RETURNING flow_key, project_key, revision, name, enabled, document, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, flowKey)
            statement.setString(2, projectKey)
            statement.setString(3, name)
            statement.setBoolean(4, enabled)
            statement.setString(5, document)
            statement.executeQuery().use { rows ->
                check(rows.next())
                rows.toFlowView()
            }
        }
    }

    suspend fun updateFlow(
        flowKey: String,
        expectedRevision: Long,
        name: String,
        enabled: Boolean,
        document: String,
    ): ScadaFlowView = write { connection ->
        requireRevision(connection.flowRevisionRow(schemaName, flowKey), expectedRevision, "流程 $flowKey")
        val sql = """
            UPDATE $schemaName.scada_flow
            SET revision = revision + 1, name = ?, enabled = ?, document = CAST(? AS JSONB), updated_at = now()
            WHERE flow_key = ?
            RETURNING flow_key, project_key, revision, name, enabled, document, created_at, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, name)
            statement.setBoolean(2, enabled)
            statement.setString(3, document)
            statement.setString(4, flowKey)
            statement.executeQuery().use { rows ->
                if (!rows.next()) scadaNotFound("SCADA 流程不存在: $flowKey")
                rows.toFlowView()
            }
        }
    }

    suspend fun flow(flowKey: String): ScadaFlowView = read { connection ->
        connection.findFlow(schemaName, flowKey) ?: scadaNotFound("SCADA 流程不存在: $flowKey")
    }

    suspend fun flowPage(projectKey: String?, pageNo: Int, pageSize: Int): PageResult<ScadaFlowView> = read { connection ->
        requirePage(pageNo, pageSize)
        val where = if (projectKey.isNullOrBlank()) "" else "WHERE project_key = ?"
        val total = if (projectKey.isNullOrBlank()) {
            connection.count("SELECT count(*) FROM $schemaName.scada_flow")
        } else {
            connection.count("SELECT count(*) FROM $schemaName.scada_flow $where", projectKey)
        }
        val sql = """
            SELECT flow_key, project_key, revision, name, enabled, document, created_at, updated_at
            FROM $schemaName.scada_flow
            $where
            ORDER BY updated_at DESC, flow_key
            LIMIT ? OFFSET ?
        """.trimIndent()
        val rows = connection.prepareStatement(sql).use { statement ->
            var index = 1
            if (!projectKey.isNullOrBlank()) statement.setString(index++, projectKey)
            statement.setInt(index++, pageSize)
            statement.setLong(index, (pageNo - 1).toLong() * pageSize)
            statement.executeQuery().use { result -> result.readFlows() }
        }
        PageResult(rows, total, total.toPageCount(pageSize))
    }

    suspend fun deleteFlow(flowKey: String) = write { connection ->
        val changed = connection.prepareStatement("DELETE FROM $schemaName.scada_flow WHERE flow_key = ?").use { statement ->
            statement.setString(1, flowKey)
            statement.executeUpdate() == 1
        }
        if (!changed) scadaNotFound("SCADA 流程不存在: $flowKey")
    }

    suspend fun variables(projectKey: String): List<ScadaVariableView> = read { connection ->
        connection.requireProject(projectKey)
        val sql = """
            SELECT project_key, variable_key, value, quality, updated_at
            FROM $schemaName.scada_variable
            WHERE project_key = ?
            ORDER BY variable_key
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, projectKey)
            statement.executeQuery().use { result -> result.readVariables() }
        }
    }

    suspend fun writeVariable(
        projectKey: String,
        variableKey: String,
        value: JsonElement?,
        quality: String,
    ): ScadaVariableView = write { connection ->
        connection.requireProject(projectKey)
        val sql = """
            INSERT INTO $schemaName.scada_variable(project_key, variable_key, value, quality, updated_at)
            VALUES (?, ?, CAST(? AS JSONB), ?, now())
            ON CONFLICT (project_key, variable_key) DO UPDATE
            SET value = EXCLUDED.value, quality = EXCLUDED.quality, updated_at = now()
            RETURNING project_key, variable_key, value, quality, updated_at
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, projectKey)
            statement.setString(2, variableKey)
            statement.setString(3, value?.let(ScadaJson::encodeElement))
            statement.setString(4, quality)
            statement.executeQuery().use { rows ->
                check(rows.next())
                rows.toVariableView()
            }
        }
    }

    suspend fun appendRunLog(
        projectKey: String,
        flowKey: String?,
        nodeId: String?,
        level: String,
        message: String,
        payload: JsonElement?,
    ) = write { connection ->
        val sql = """
            INSERT INTO $schemaName.scada_run_log(project_key, flow_key, node_id, level, message, payload)
            VALUES (?, ?, ?, ?, ?, CAST(? AS JSONB))
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, projectKey)
            statement.setString(2, flowKey)
            statement.setString(3, nodeId)
            statement.setString(4, level)
            statement.setString(5, message)
            statement.setString(6, payload?.let(ScadaJson::encodeElement))
            statement.executeUpdate()
        }
    }

    suspend fun runLogs(projectKey: String, limit: Int): List<ScadaRunLogView> = read { connection ->
        connection.requireProject(projectKey)
        val sql = """
            SELECT id, project_key, flow_key, node_id, level, message, payload, created_at
            FROM $schemaName.scada_run_log
            WHERE project_key = ?
            ORDER BY id DESC
            LIMIT ?
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, projectKey)
            statement.setInt(2, limit.coerceIn(1, 500))
            statement.executeQuery().use { result -> result.readRunLogs() }
        }
    }

    private fun Connection.requireProject(projectKey: String) {
        if (findProject(schemaName, projectKey) == null) scadaNotFound("SCADA 项目不存在: $projectKey")
    }

    private suspend fun <T> read(block: (Connection) -> T): T = transaction(true, block)

    private suspend fun <T> write(block: (Connection) -> T): T = transaction(false, block)

    private suspend fun <T> transaction(readOnly: Boolean, block: (Connection) -> T): T = withContext(Dispatchers.IO) {
        dataSource.connection.use { connection ->
            connection.isReadOnly = readOnly
            connection.autoCommit = false
            try {
                val result = block(connection)
                connection.commit()
                result
            } catch (cause: Throwable) {
                connection.rollback()
                throw cause
            }
        }
    }
}

private fun Connection.projectRevisionRow(schema: String, projectKey: String): Long = rows(
    "SELECT revision FROM $schema.scada_project WHERE project_key = ?",
    projectKey,
) { it.getLong(1) }.singleOrNull() ?: scadaNotFound("SCADA 项目不存在: $projectKey")

private fun Connection.screenRevisionRow(schema: String, screenKey: String): Long = rows(
    "SELECT revision FROM $schema.scada_screen WHERE screen_key = ?",
    screenKey,
) { it.getLong(1) }.singleOrNull() ?: scadaNotFound("SCADA 画面不存在: $screenKey")

private fun Connection.flowRevisionRow(schema: String, flowKey: String): Long = rows(
    "SELECT revision FROM $schema.scada_flow WHERE flow_key = ?",
    flowKey,
) { it.getLong(1) }.singleOrNull() ?: scadaNotFound("SCADA 流程不存在: $flowKey")

private fun Connection.findProject(schema: String, projectKey: String): ScadaProjectView? = rows(
    """
        SELECT project_key, revision, name, description, settings, created_at, updated_at
        FROM $schema.scada_project
        WHERE project_key = ?
    """.trimIndent(),
    projectKey,
) { it.toProjectView() }.singleOrNull()

private fun Connection.findScreen(schema: String, screenKey: String): ScadaScreenView? = rows(
    """
        SELECT screen_key, project_key, revision, name, width, height, background, document, created_at, updated_at
        FROM $schema.scada_screen
        WHERE screen_key = ?
    """.trimIndent(),
    screenKey,
) { it.toScreenView() }.singleOrNull()

private fun Connection.findFlow(schema: String, flowKey: String): ScadaFlowView? = rows(
    """
        SELECT flow_key, project_key, revision, name, enabled, document, created_at, updated_at
        FROM $schema.scada_flow
        WHERE flow_key = ?
    """.trimIndent(),
    flowKey,
) { it.toFlowView() }.singleOrNull()

private fun ResultSet.readProjects(): List<ScadaProjectView> = buildList {
    while (next()) add(toProjectView())
}

private fun ResultSet.readScreens(): List<ScadaScreenView> = buildList {
    while (next()) add(toScreenView())
}

private fun ResultSet.readFlows(): List<ScadaFlowView> = buildList {
    while (next()) add(toFlowView())
}

private fun ResultSet.readVariables(): List<ScadaVariableView> = buildList {
    while (next()) add(toVariableView())
}

private fun ResultSet.readRunLogs(): List<ScadaRunLogView> = buildList {
    while (next()) add(toRunLogView())
}

private fun ResultSet.toProjectView(): ScadaProjectView = ScadaProjectView(
    projectKey = getString("project_key"),
    revision = getLong("revision"),
    name = getString("name"),
    description = getString("description"),
    settings = ScadaJson.decodeElement(getString("settings")),
    createdAt = getTimestamp("created_at").toInstant().toString(),
    updatedAt = getTimestamp("updated_at").toInstant().toString(),
)

private fun ResultSet.toScreenView(): ScadaScreenView = ScadaScreenView(
    screenKey = getString("screen_key"),
    projectKey = getString("project_key"),
    revision = getLong("revision"),
    name = getString("name"),
    width = getInt("width"),
    height = getInt("height"),
    background = getString("background"),
    document = ScadaJson.decodeScreen(getString("document")),
    createdAt = getTimestamp("created_at").toInstant().toString(),
    updatedAt = getTimestamp("updated_at").toInstant().toString(),
)

private fun ResultSet.toFlowView(): ScadaFlowView = ScadaFlowView(
    flowKey = getString("flow_key"),
    projectKey = getString("project_key"),
    revision = getLong("revision"),
    name = getString("name"),
    enabled = getBoolean("enabled"),
    document = ScadaJson.decodeFlow(getString("document")),
    createdAt = getTimestamp("created_at").toInstant().toString(),
    updatedAt = getTimestamp("updated_at").toInstant().toString(),
)

private fun ResultSet.toVariableView(): ScadaVariableView = ScadaVariableView(
    projectKey = getString("project_key"),
    variableKey = getString("variable_key"),
    value = getString("value")?.let(ScadaJson::decodeElement),
    quality = getString("quality"),
    updatedAt = getTimestamp("updated_at").toInstant().toString(),
)

private fun ResultSet.toRunLogView(): ScadaRunLogView = ScadaRunLogView(
    id = getLong("id"),
    projectKey = getString("project_key"),
    flowKey = getString("flow_key"),
    nodeId = getString("node_id"),
    level = getString("level"),
    message = getString("message"),
    payload = getString("payload")?.let(ScadaJson::decodeElement),
    createdAt = getTimestamp("created_at").toInstant().toString(),
)

private fun requireRevision(current: Long, expected: Long, resource: String) {
    if (current != expected) {
        scadaConflict("$resource revision 已变更，当前为 $current，提交为 $expected")
    }
}

private fun requirePage(pageNo: Int, pageSize: Int) {
    if (pageNo < 1) scadaBadRequest("pageNo 必须大于 0")
    if (pageSize !in 1..100) scadaBadRequest("pageSize 必须在 1 到 100 之间")
}

private fun Connection.count(sql: String, vararg values: Any?): Long = prepareStatement(sql).use { statement ->
    values.forEachIndexed { index, value -> statement.setObject(index + 1, value) }
    statement.executeQuery().use { rows ->
        check(rows.next())
        rows.getLong(1)
    }
}

private fun Long.toPageCount(pageSize: Int): Long = if (this == 0L) 0L else (this + pageSize - 1) / pageSize

private fun <T> Connection.rows(sql: String, vararg values: Any?, map: (ResultSet) -> T): List<T> =
    prepareStatement(sql).use { statement ->
        values.forEachIndexed { index, value -> statement.setObject(index + 1, value) }
        statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
    }

private val POSTGRESQL_SCHEMA = Regex("[a-z_][a-z0-9_]{0,62}")
