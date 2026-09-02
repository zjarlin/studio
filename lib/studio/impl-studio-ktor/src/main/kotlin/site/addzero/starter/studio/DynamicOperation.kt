package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.lowcode.DynamicOperation
import site.addzero.platform.lowcode.DynamicOperationResolver
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.web.platformObjectMapper
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA

@Single
internal class DatabaseDynamicOperationResolver(
    private val dataSource: HikariDataSource,
) : DynamicOperationResolver {
    private val objectMapper = platformObjectMapper()
    @Volatile
    private var tableAvailable: Boolean? = null

    override fun resolve(method: LowcodeHttpMethod, path: String): DynamicOperation? {
        val matches = operations().mapNotNull { candidate ->
            if (candidate.operation.method != method) return@mapNotNull null
            val pathParameters = matchOperationPath(candidate.operation.path, path) ?: return@mapNotNull null
            DynamicOperation(candidate.ownerSchemaName, candidate.operation, pathParameters)
        }
        require(matches.size <= 1) { "动态 REST 操作重复: $method $path" }
        return matches.singleOrNull()
    }

    private fun operations(): List<OperationCandidate> {
        if (!hasContractTable()) return emptyList()
        return dataSource.connection.use { connection ->
            connection.prepareStatement(OPERATIONS_SQL).use { statement ->
                statement.executeQuery().use { rows ->
                    buildList {
                        while (rows.next()) {
                            val ownerSchemaName = rows.getString("owner_qualified_name").replace('.', '_')
                            val operations = objectMapper.readTree(rows.getString("operations"))
                            operations.forEach { node ->
                                val operation = objectMapper.treeToValue(node, LsiLowcodeCustomOperation::class.java)
                                if (operation.authenticated &&
                                    operation.transport == LowcodeOperationTransport.HTTP &&
                                    operation.implementation == LowcodeOperationImplementation.GENERATED &&
                                    operation.storedFunctionCode != null
                                ) {
                                    add(OperationCandidate(ownerSchemaName, operation))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun hasContractTable(): Boolean {
        tableAvailable?.let { return it }
        val available = dataSource.connection.use { connection ->
            connection.prepareStatement(CONTRACT_TABLE_EXISTS_SQL).use { statement ->
                statement.setString(1, "$DEFAULT_STUDIO_SCHEMA.lowcode_api_contract")
                statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
            }
        }
        tableAvailable = available
        return available
    }

    private data class OperationCandidate(
        val ownerSchemaName: String,
        val operation: LsiLowcodeCustomOperation,
    )

    private companion object {
        const val CONTRACT_TABLE_EXISTS_SQL = "SELECT to_regclass(?) IS NOT NULL"
        val OPERATIONS_SQL = """
            SELECT (library.spec ->> 'packagePrefix') || '.' || feature.feature_code || '.' || contract.class_name
                       AS owner_qualified_name,
                   contract.operations
            FROM $DEFAULT_STUDIO_SCHEMA.lowcode_api_contract contract
            INNER JOIN $DEFAULT_STUDIO_SCHEMA.library_feature feature ON feature.id = contract.feature_id
            INNER JOIN $DEFAULT_STUDIO_SCHEMA.library_definition library ON library.id = feature.library_id
            WHERE contract.status = 1
            ORDER BY contract.contract_code
        """.trimIndent()
    }
}

internal fun matchOperationPath(template: String, path: String): Map<String, String>? {
    val templateSegments = template.trim('/').split('/').filter(String::isNotEmpty)
    val pathSegments = path.trim('/').split('/').filter(String::isNotEmpty)
    if (templateSegments.size != pathSegments.size) return null
    return buildMap {
        templateSegments.zip(pathSegments).forEach { (expected, actual) ->
            if (expected.startsWith('{') && expected.endsWith('}')) {
                put(expected.substring(1, expected.lastIndex), actual)
            } else if (expected != actual) {
                return null
            }
        }
    }
}
