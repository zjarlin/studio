package site.addzero.studio.server

import com.zaxxer.hikari.HikariDataSource
import site.addzero.ddl.compiler.DdlCompiler
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
import site.addzero.ddlgenerator.core.dialect.AutoDdlDialects
import site.addzero.ddlgenerator.core.diff.SchemaDiffPlanner
import site.addzero.ddlgenerator.core.model.AutoDdlSchema
import site.addzero.ddlgenerator.core.options.AutoDdlDiffOptions
import site.addzero.ddlgenerator.core.options.AutoDdlOptions
import site.addzero.ddlgenerator.jdbc.JdbcAutoDdlSchemaAdapter
import site.addzero.util.DatabaseMetadataReader
import site.addzero.util.db.DatabaseType
import java.sql.Connection
import javax.sql.DataSource

/** 在应用数据库中为当前 contributor 执行非破坏性 AutoDDL。 */
class ApplicationSchemaMigrator(
    private val dataSource: DataSource,
    private val metadataSchema: String,
    private val targetSchema: String = "public",
) {
    fun migrate(contributorId: String) {
        val hikari = dataSource as? HikariDataSource ?: return
        if (!hikari.jdbcUrl.startsWith("jdbc:postgresql:")) {
            return
        }
        val metadata = dataSource.connection.use { connection ->
            connection.schema = metadataSchema
            LowcodeMetadataDatabaseReader.readRuntime(connection)
        }
        val desired = DdlCompiler.compile(
            metadata.models.filter { model -> model.contributorId == contributorId },
        )
        val actual = readActualSchema(hikari, desired.tables.map { table -> table.name })
        val operations = SchemaDiffPlanner.plan(
            desired,
            actual,
            AutoDdlDiffOptions(
                ddlOptions = AutoDdlOptions(
                    includeForeignKeys = false,
                    includeIndexes = false,
                    includeComments = true,
                    includeSequences = false,
                ),
                allowDestructiveChanges = false,
            ),
        )
        val statements = AutoDdlDialects.require(DatabaseType.POSTGRESQL).render(operations)
        if (statements.isNotEmpty()) {
            execute(statements)
        }
    }

    private fun readActualSchema(
        dataSource: HikariDataSource,
        tableNames: List<String>,
    ): AutoDdlSchema {
        if (tableNames.isEmpty()) {
            return AutoDdlSchema(emptyList())
        }
        val reader = DatabaseMetadataReader(
            url = dataSource.jdbcUrl,
            username = dataSource.username,
            password = dataSource.password,
        )
        val tables = reader.getTableMetaData(
            schema = targetSchema,
            includeRules = tableNames,
        )
        return JdbcAutoDdlSchemaAdapter.from(tables)
    }

    private fun execute(statements: List<String>) {
        dataSource.connection.use { connection ->
            connection.schema = targetSchema
            connection.autoCommit = false
            try {
                lock(connection)
                connection.createStatement().use { statement ->
                    statements.forEach(statement::execute)
                }
                connection.commit()
            } catch (cause: Throwable) {
                connection.rollback()
                throw cause
            }
        }
    }

    private fun lock(connection: Connection) {
        connection.prepareStatement("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))").use { statement ->
            statement.setString(1, "code-studio:auto-ddl:$targetSchema")
            statement.execute()
        }
    }
}
