package site.addzero.studio.metadata

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import java.sql.ResultSet

private val FUNCTION_CODE = Regex("[a-z][A-Za-z0-9.]*")
private val FUNCTION_PARAMETER = Regex("[a-z][A-Za-z0-9]*")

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
               function.parameter_names, function.dependencies, function.body, function.status,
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
    val code = command.optionalText("functionCode")
    if (code == null || !FUNCTION_CODE.matches(code)) errors += "functionCode 必须使用小驼峰或点分标识"
    if (command.optionalText("name") == null) errors += "函数名称不能为空"
    if (command.optionalText("body") == null) errors += "函数脚本不能为空"
    val parameters = command.stringArray("parameterNames")
    if (parameters.any { parameter -> !FUNCTION_PARAMETER.matches(parameter) }) errors += "参数必须使用小驼峰标识"
    if (parameters.distinct().size != parameters.size) errors += "函数参数不能重复"
    val dependencies = command.stringArray("dependencies")
    if (dependencies.any { dependency -> !FUNCTION_CODE.matches(dependency) }) errors += "依赖必须使用小驼峰或点分标识"
    if (dependencies.distinct().size != dependencies.size) errors += "函数依赖不能重复"
    if (code != null && code in dependencies) errors += "函数不能依赖自身"
    val id = command.optionalLong("id")
    if (id != null) requireEditableResource("lowcode_function", id, "函数")
    if (code != null && hasOtherFunction(id, code)) errors += "functionCode 已存在: $code"
    val missingDependencies = dependencies.filterNot(::functionCodeExists)
    if (missingDependencies.isNotEmpty()) errors += "依赖函数不存在: ${missingDependencies.joinToString()}"
    return MetadataValidationResult(errors.isEmpty(), errors.distinct())
}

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
        if (!deleteById("lowcode_function", id)) notFound("函数不存在: $id")
    }
    return true
}

private fun MetadataSession.insertFunction(command: JsonNode): Long {
    val sql = """
        INSERT INTO $schema.lowcode_function
            (feature_id, function_code, name, language, parameter_names, dependencies, body, status)
        VALUES (?, ?, ?, 'GROOVY', ?::jsonb, ?::jsonb, ?, 1)
        RETURNING id
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, command.requiredLong("featureId"))
        statement.setString(2, command.requiredText("functionCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setString(4, mapper.writeValueAsString(command.stringArray("parameterNames")))
        statement.setString(5, mapper.writeValueAsString(command.stringArray("dependencies")))
        statement.setString(6, command.requiredText("body"))
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun MetadataSession.updateFunction(id: Long, command: JsonNode) {
    val sql = """
        UPDATE $schema.lowcode_function
        SET feature_id = ?, function_code = ?, name = ?, language = 'GROOVY',
            parameter_names = ?::jsonb, dependencies = ?::jsonb, body = ?, status = 1,
            update_time = CURRENT_TIMESTAMP
        WHERE id = ?
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, command.requiredLong("featureId"))
        statement.setString(2, command.requiredText("functionCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setString(4, mapper.writeValueAsString(command.stringArray("parameterNames")))
        statement.setString(5, mapper.writeValueAsString(command.stringArray("dependencies")))
        statement.setString(6, command.requiredText("body"))
        statement.setLong(7, id)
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

private fun MetadataSession.functionCodeExists(code: String): Boolean =
    exists("SELECT 1 FROM $schema.lowcode_function WHERE function_code = ?") { setString(1, code) }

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
    put("status", getInt("status"))
}
