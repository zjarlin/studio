package site.addzero.studio.metadata

import groovy.lang.GroovyShell
import org.apache.commons.jexl3.JexlBuilder
import org.apache.commons.jexl3.JexlFeatures
import org.apache.commons.jexl3.introspection.JexlPermissions
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import java.sql.ResultSet

private val FUNCTION_CODE = Regex("[a-z][A-Za-z0-9.]*")
private val FUNCTION_PARAMETER = Regex("[a-z][A-Za-z0-9]*")
private val FUNCTION_LANGUAGES = setOf("JEXL", "GROOVY")
private val JEXL = JexlBuilder()
    .strict(true)
    .silent(false)
    .safe(false)
    .features(
        JexlFeatures.createScript()
            .newInstance(false)
            .pragma(false)
            .annotation(false)
            .lambda(false)
            .sideEffectGlobal(false)
            .importPragma(false)
            .namespacePragma(false),
    )
    .permissions(JexlPermissions.SECURE)
    .create()

internal fun MetadataSession.functionList(request: JsonNode): List<ObjectNode> {
    val featureId = request.optionalLong("featureId")
    val keyword = request.optionalText("keyword")
    val filters = buildList {
        if (featureId != null) add("function.feature_id = ?")
        if (keyword != null) add("(function.function_code ILIKE ? OR function.name ILIKE ?)")
    }
    val sql = "SELECT function.id FROM $schema.lowcode_function function" +
        filters.takeIf(List<String>::isNotEmpty)?.joinToString(prefix = " WHERE ", separator = " AND ").orEmpty() +
        " ORDER BY function.function_code"
    val ids = connection.prepareStatement(sql).use { statement ->
        var index = 1
        if (featureId != null) statement.setLong(index++, featureId)
        if (keyword != null) {
            val pattern = "%$keyword%"
            statement.setString(index++, pattern)
            statement.setString(index, pattern)
        }
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) add(rows.getLong(1))
            }
        }
    }
    return ids.map(::functionDetail)
}

internal fun MetadataSession.functionDetail(id: Long): ObjectNode {
    val sql = """
        SELECT function.id, function.feature_id, function.function_code, function.name,
               function.parameter_names, function.dependencies, function.body, function.language, function.status,
               (library.spec ->> 'packagePrefix') || '.' || feature.feature_code AS feature_package_name,
               definition.code AS contributor_id
        FROM $schema.lowcode_function function
        INNER JOIN $schema.library_feature feature ON feature.id = function.feature_id
        INNER JOIN $schema.library_definition library ON library.id = feature.library_id
        INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
        WHERE function.id = ?
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("函数不存在: $id")
            rows.toFunction(mapper)
        }
    }
}

internal fun MetadataSession.validateFunction(command: JsonNode): MetadataValidationResult {
    val errors = mutableListOf<String>()
    val featureId = runCatching { command.requiredLong("featureId") }
        .getOrElse { cause ->
            errors += cause.message ?: "featureId 不合法"
            return MetadataValidationResult(false, errors)
        }
    requireEditableFeature(featureId)
    val id = command.optionalLong("id")
    val code = command.optionalText("functionCode")
    if (code == null || !FUNCTION_CODE.matches(code)) errors += "functionCode 必须使用小驼峰或点分标识"
    if (command.optionalText("name") == null) errors += "函数名称不能为空"
    val language = command.optionalText("language") ?: "JEXL"
    if (language !in FUNCTION_LANGUAGES) errors += "不支持的函数语言: $language"
    if (language == "GROOVY" && (id == null || functionLanguage(id) != "GROOVY")) {
        errors += "新函数只能使用 JEXL，Groovy 仅用于兼容存量函数"
    }
    val body = command.optionalText("body")
    if (body == null) {
        errors += "函数脚本不能为空"
    } else {
        if (language in FUNCTION_LANGUAGES) validateStoredFunctionScript(body, language)?.let(errors::add)
    }
    val parameters = command.stringArray("parameterNames")
    if (parameters.any { parameter -> !FUNCTION_PARAMETER.matches(parameter) }) errors += "参数必须使用小驼峰标识"
    if (parameters.distinct().size != parameters.size) errors += "函数参数不能重复"
    val dependencies = command.stringArray("dependencies")
    if (dependencies.any { dependency -> !FUNCTION_CODE.matches(dependency) }) errors += "依赖必须使用小驼峰或点分标识"
    if (dependencies.distinct().size != dependencies.size) errors += "函数依赖不能重复"
    if (code != null && code in dependencies) errors += "函数不能依赖自身"
    if (id != null) requireEditableResource("lowcode_function", id, "函数")
    if (code != null && hasOtherFunction(id, code)) errors += "functionCode 已存在: $code"
    val missingDependencies = dependencies.filterNot(::storedFunctionExists)
    if (missingDependencies.isNotEmpty()) errors += "依赖函数不存在: ${missingDependencies.joinToString()}"
    if (code != null) {
        val currentCode = id?.let(::functionCode)
        if (currentCode != null && currentCode != code) {
            val dependents = dependentFunctions(currentCode, id)
            if (dependents.isNotEmpty()) {
                errors += "函数 $currentCode 仍被其他函数依赖，不能改名: ${dependents.joinToString()}"
            }
        }
        val graphValidation = validateFunctionGraph(id, code, dependencies)
        if (graphValidation != null) errors += graphValidation
    }
    return MetadataValidationResult(errors.isEmpty(), errors.distinct())
}

internal fun validateStoredFunctionScript(body: String, language: String = "JEXL"): String? =
    runCatching {
        when (language) {
            "JEXL" -> JEXL.createScript(body)
            "GROOVY" -> GroovyShell().parse(body)
            else -> error("不支持的函数语言: $language")
        }
    }
        .exceptionOrNull()
        ?.let { cause -> "$language 脚本语法错误: ${cause.message ?: cause::class.simpleName}" }

internal fun MetadataSession.saveFunction(command: JsonNode): ObjectNode {
    val validation = validateFunction(command)
    if (!validation.valid) badRequest(validation.errors.joinToString("；"))
    val id = command.optionalLong("id")
    val savedId = if (id == null) insertFunction(command) else {
        updateFunction(id, command)
        id
    }
    return functionDetail(savedId)
}

internal fun MetadataSession.deleteFunctions(ids: List<Long>): Boolean {
    ids.forEach { id ->
        requireEditableResource("lowcode_function", id, "函数")
        val code = functionCode(id)
        val dependents = dependentFunctions(code, id)
        if (dependents.isNotEmpty()) {
            badRequest("函数 $code 仍被其他函数依赖，不能删除: ${dependents.joinToString()}")
        }
        if (!deleteById("lowcode_function", id)) notFound("函数不存在: $id")
    }
    return true
}

private fun MetadataSession.insertFunction(command: JsonNode): Long {
    val sql = """
        INSERT INTO $schema.lowcode_function
            (feature_id, function_code, name, language, parameter_names, dependencies, body, status)
        VALUES (?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, 1)
        RETURNING id
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, command.requiredLong("featureId"))
        statement.setString(2, command.requiredText("functionCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setString(4, command.optionalText("language") ?: "JEXL")
        statement.setString(5, mapper.writeValueAsString(command.stringArray("parameterNames")))
        statement.setString(6, mapper.writeValueAsString(command.stringArray("dependencies")))
        statement.setString(7, command.requiredText("body"))
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun MetadataSession.updateFunction(id: Long, command: JsonNode) {
    val sql = """
        UPDATE $schema.lowcode_function
        SET feature_id = ?, function_code = ?, name = ?, language = ?,
            parameter_names = ?::jsonb, dependencies = ?::jsonb, body = ?, status = 1,
            update_time = CURRENT_TIMESTAMP
        WHERE id = ?
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, command.requiredLong("featureId"))
        statement.setString(2, command.requiredText("functionCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setString(4, command.optionalText("language") ?: "JEXL")
        statement.setString(5, mapper.writeValueAsString(command.stringArray("parameterNames")))
        statement.setString(6, mapper.writeValueAsString(command.stringArray("dependencies")))
        statement.setString(7, command.requiredText("body"))
        statement.setLong(8, id)
        if (statement.executeUpdate() != 1) notFound("函数不存在: $id")
    }
}

private fun MetadataSession.hasOtherFunction(id: Long?, code: String): Boolean {
    val idFilter = if (id == null) "" else "AND id <> ?"
    return exists("SELECT 1 FROM $schema.lowcode_function WHERE function_code = ? $idFilter") {
        setString(1, code)
        if (id != null) setLong(2, id)
    }
}

internal fun MetadataSession.storedFunctionExists(code: String): Boolean =
    exists("SELECT 1 FROM $schema.lowcode_function WHERE function_code = ?") { setString(1, code) }

private fun MetadataSession.functionCode(id: Long): String =
    connection.prepareStatement("SELECT function_code FROM $schema.lowcode_function WHERE id = ?").use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("函数不存在: $id")
            rows.getString(1)
        }
    }

private fun MetadataSession.functionLanguage(id: Long): String? =
    connection.prepareStatement("SELECT language FROM $schema.lowcode_function WHERE id = ?").use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows -> if (rows.next()) rows.getString(1) else null }
    }

private fun MetadataSession.dependentFunctions(code: String, excludedId: Long?): List<String> {
    val filter = if (excludedId == null) "" else "WHERE id <> ?"
    val sql = "SELECT function_code, dependencies FROM $schema.lowcode_function $filter"
    return connection.prepareStatement(sql).use { statement ->
        if (excludedId != null) statement.setLong(1, excludedId)
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) {
                    val dependencies = mapper.readTree(rows.getString("dependencies")) as? ArrayNode
                    if (dependencies?.any { item -> item.stringValue() == code } == true) {
                        add(rows.getString("function_code"))
                    }
                }
            }.sorted()
        }
    }
}

private fun MetadataSession.validateFunctionGraph(
    id: Long?,
    code: String,
    dependencies: List<String>,
): String? {
    val graph: MutableMap<String, List<String>> = connection.prepareStatement(
        "SELECT id, function_code, dependencies FROM $schema.lowcode_function",
    ).use { statement ->
        statement.executeQuery().use { rows ->
            buildMap<String, List<String>> {
                while (rows.next()) {
                    if (rows.getLong("id") != id) {
                        val values = mapper.readTree(rows.getString("dependencies")) as? ArrayNode
                        put(
                            rows.getString("function_code"),
                            buildList<String> {
                                values?.forEach { item -> add(item.stringValue()) }
                            },
                        )
                    }
                }
            }
        }
    }.toMutableMap().apply { this[code] = dependencies }
    val missing = dependencies.filterNot(graph::containsKey)
    if (missing.isNotEmpty()) return "依赖函数不存在: ${missing.distinct().joinToString()}"
    val visiting = linkedSetOf<String>()
    val visited = mutableSetOf<String>()
    fun findCycle(current: String, path: List<String>): List<String>? {
        if (current in visiting) return path.dropWhile { item -> item != current } + current
        if (!visited.add(current)) return null
        visiting += current
        graph[current].orEmpty().forEach { dependency ->
            findCycle(dependency, path + current)?.let { return it }
        }
        visiting -= current
        return null
    }
    return graph.keys.asSequence().mapNotNull { function -> findCycle(function, emptyList()) }.firstOrNull()
        ?.joinToString(" -> ")
        ?.let { cycle -> "函数依赖存在循环: $cycle" }
}

private fun JsonNode.stringArray(name: String): List<String> {
    val values = get(name) as? ArrayNode ?: return emptyList()
    val result = mutableListOf<String>()
    values.forEach { value -> result += value.stringValue().trim() }
    return result
}

private fun ResultSet.toFunction(mapper: tools.jackson.databind.ObjectMapper): ObjectNode = mapper.createObjectNode().apply {
    put("id", getLong("id"))
    put("featureId", getLong("feature_id"))
    put("featurePackageName", getString("feature_package_name"))
    put("contributorId", getString("contributor_id"))
    put("functionCode", getString("function_code"))
    put("name", getString("name"))
    set("parameterNames", mapper.readTree(getString("parameter_names")))
    set("dependencies", mapper.readTree(getString("dependencies")))
    put("body", getString("body"))
    put("language", getString("language"))
    put("status", getInt("status"))
}
