package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.lowcode.StoredFunctionCatalog
import site.addzero.platform.lowcode.StoredFunctionDefinition
import site.addzero.platform.lowcode.StoredFunctionLanguage
import site.addzero.platform.web.platformObjectMapper
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA

@Single
internal class DatabaseStoredFunctionCatalog(
    private val dataSource: HikariDataSource,
) : StoredFunctionCatalog {
    private val objectMapper = platformObjectMapper()
    @Volatile
    private var tableAvailable: Boolean? = null

    override val priority: Int
        get() = if (hasFunctionTable()) 100 else 0

    override val functions: List<StoredFunctionDefinition>
        get() {
            if (!hasFunctionTable()) return emptyList()
            return dataSource.connection.use { connection ->
                connection.prepareStatement(FUNCTIONS_SQL).use { statement ->
                    statement.executeQuery().use { rows ->
                        buildList {
                            while (rows.next()) {
                                add(
                                    StoredFunctionDefinition(
                                        code = rows.getString("function_code"),
                                        name = rows.getString("name"),
                                        parameterNames = readStringList(rows.getString("parameter_names")),
                                        dependencies = readStringList(rows.getString("dependencies")).toSet(),
                                        body = rows.getString("body"),
                                        language = StoredFunctionLanguage.valueOf(rows.getString("language")),
                                    ),
                                )
                            }
                        }
                    }
                }
            }
        }

    private fun hasFunctionTable(): Boolean {
        tableAvailable?.let { return it }
        val available = dataSource.connection.use { connection ->
            connection.prepareStatement(FUNCTION_TABLE_EXISTS_SQL).use { statement ->
                statement.setString(1, "$DEFAULT_STUDIO_SCHEMA.lowcode_function")
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }
        tableAvailable = available
        return available
    }

    private fun readStringList(json: String): List<String> {
        val values = objectMapper.readTree(json)
        return buildList { values.forEach { value -> add(value.stringValue()) } }
    }

    private companion object {
        const val FUNCTION_TABLE_EXISTS_SQL = "SELECT to_regclass(?) IS NOT NULL"
        val FUNCTIONS_SQL = """
            SELECT function_code, name, language, parameter_names, dependencies, body
            FROM $DEFAULT_STUDIO_SCHEMA.lowcode_function
            WHERE status = 1
            ORDER BY function_code
        """.trimIndent()
    }
}
