package site.addzero.studio.metadata

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode

private val CONTRACT_CODE = Regex("[a-z][A-Za-z0-9]*")
private val CLASS_NAME = Regex("[A-Z][A-Za-z0-9_]*Service")
private val HTTP_METHODS = setOf("GET", "POST", "PUT", "PATCH", "DELETE")
private val TRANSPORTS = setOf("HTTP", "SSE", "WEBSOCKET")
private val IMPLEMENTATIONS = setOf("GENERATED", "EXISTING_REST")
private val EXPOSURES = setOf("AUTO", "REQUIRED")

internal fun MetadataSession.contractList(request: JsonNode): List<ObjectNode> {
    val featureId = request.optionalLong("featureId")
    val keyword = request.optionalText("keyword")
    val predicates = buildList {
        featureId?.let { add("contract.feature_id = ?") }
        keyword?.let { add("concat_ws(' ', contract.contract_code, contract.name, contract.class_name) ILIKE ?") }
    }
    val sql = """
        SELECT contract.id, contract.feature_id, contract.contract_code, contract.name,
               contract.class_name, contract.path, contract.status, contract.version,
               contract.description, contract.operations, contract.agent_exposure,
               (library.spec ->> 'packagePrefix') || '.' || feature.feature_code AS package_name,
               definition.code AS contributor_id
        FROM $schema.lowcode_api_contract contract
        INNER JOIN $schema.library_feature feature ON feature.id = contract.feature_id
        INNER JOIN $schema.library_definition library ON library.id = feature.library_id
        INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
        ${predicates.takeIf { it.isNotEmpty() }?.joinToString(" AND ", prefix = "WHERE ").orEmpty()}
        ORDER BY contract.contract_code
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        var index = 1
        featureId?.let { statement.setLong(index++, it) }
        keyword?.let { statement.setString(index, "%$it%") }
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) add(rows.toContract(mapper))
            }
        }
    }
}

internal fun MetadataSession.contractDetail(id: Long): ObjectNode {
    val sql = """
        SELECT contract.id, contract.feature_id, contract.contract_code, contract.name,
               contract.class_name, contract.path, contract.status, contract.version,
               contract.description, contract.operations, contract.agent_exposure,
               (library.spec ->> 'packagePrefix') || '.' || feature.feature_code AS package_name,
               definition.code AS contributor_id
        FROM $schema.lowcode_api_contract contract
        INNER JOIN $schema.library_feature feature ON feature.id = contract.feature_id
        INNER JOIN $schema.library_definition library ON library.id = feature.library_id
        INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
        WHERE contract.id = ?
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("契约不存在: $id")
            rows.toContract(mapper)
        }
    }
}

internal fun MetadataSession.validateContract(command: JsonNode): MetadataValidationResult {
    val errors = mutableListOf<String>()
    val featureId = runCatching { command.requiredLong("featureId") }
        .getOrElse { cause ->
            errors += cause.message ?: "featureId 不合法"
            return MetadataValidationResult(false, errors)
        }
    requireEditableFeature(featureId)

    val contractCode = command.optionalText("contractCode")
    if (contractCode == null || !CONTRACT_CODE.matches(contractCode)) {
        errors += "contractCode 必须使用小驼峰标识"
    }
    if (command.optionalText("name") == null) errors += "契约名称不能为空"
    val className = command.optionalText("className")
    if (className == null || !CLASS_NAME.matches(className)) errors += "className 必须以 Service 结尾"
    val path = command.optionalText("path")
    if (path == null || !path.startsWith('/')) errors += "path 必须以 / 开头"
    if (command.intOrDefault("version", 1) <= 0) errors += "契约版本必须大于 0"

    val operations = command.arrayOrEmpty("operations", mapper)
    if (operations.isEmpty()) errors += "契约至少需要一个操作"
    val operationCodes = mutableSetOf<String>()
    operations.forEachIndexed { index, operation -> validateOperation(operation, index, operationCodes, errors) }
    validateAgentExposure(command, operations, errors)

    val id = command.optionalLong("id")
    if (id != null) requireEditableResource("lowcode_api_contract", id, "契约")
    if (contractCode != null && hasOtherContract(id, "contract_code", contractCode)) {
        errors += "contractCode 已存在: $contractCode"
    }
    if (className != null && hasOtherContractInFeature(id, featureId, className)) {
        errors += "当前功能下 className 已存在: $className"
    }
    return MetadataValidationResult(errors.isEmpty(), errors.distinct())
}

internal fun MetadataSession.saveContract(command: JsonNode): ObjectNode {
    val validation = validateContract(command)
    if (!validation.valid) badRequest(validation.errors.joinToString("；"))
    val id = command.optionalLong("id")
    val savedId = if (id == null) insertContract(command) else {
        updateContract(id, command)
        id
    }
    return contractDetail(savedId)
}

internal fun MetadataSession.deleteContracts(ids: List<Long>): Boolean {
    ids.forEach { id ->
        requireEditableResource("lowcode_api_contract", id, "契约")
        if (!deleteById("lowcode_api_contract", id)) notFound("契约不存在: $id")
    }
    return true
}

private fun MetadataSession.insertContract(command: JsonNode): Long {
    val sql = """
        INSERT INTO $schema.lowcode_api_contract
            (feature_id, contract_code, name, class_name, path, status, version, description, operations, agent_exposure)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSONB), CAST(? AS JSONB))
        RETURNING id
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        bindContract(statement, command)
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun MetadataSession.updateContract(id: Long, command: JsonNode) {
    val sql = """
        UPDATE $schema.lowcode_api_contract
        SET feature_id = ?, contract_code = ?, name = ?, class_name = ?, path = ?,
            status = ?, version = ?, description = ?, operations = CAST(? AS JSONB),
            agent_exposure = CAST(? AS JSONB), update_time = CURRENT_TIMESTAMP
        WHERE id = ?
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        bindContract(statement, command)
        statement.setLong(11, id)
        if (statement.executeUpdate() != 1) notFound("契约不存在: $id")
    }
}

private fun MetadataSession.bindContract(statement: java.sql.PreparedStatement, command: JsonNode) {
    statement.setLong(1, command.requiredLong("featureId"))
    statement.setString(2, command.requiredText("contractCode"))
    statement.setString(3, command.requiredText("name"))
    statement.setString(4, command.requiredText("className"))
    statement.setString(5, command.requiredText("path"))
    statement.setInt(6, command.intOrDefault("status", 1))
    statement.setInt(7, command.intOrDefault("version", 1))
    statement.setString(8, command.optionalText("description"))
    statement.setString(9, mapper.writeValueAsString(command.arrayOrEmpty("operations", mapper)))
    statement.setString(10, mapper.writeValueAsString(canonicalAgentExposure(command)))
}

private fun MetadataSession.hasOtherContract(id: Long?, column: String, value: String): Boolean {
    val filter = if (id == null) "" else " AND id <> ?"
    return exists("SELECT 1 FROM $schema.lowcode_api_contract WHERE $column = ?$filter") {
        setString(1, value)
        if (id != null) setLong(2, id)
    }
}

private fun MetadataSession.hasOtherContractInFeature(id: Long?, featureId: Long, className: String): Boolean {
    val filter = if (id == null) "" else " AND id <> ?"
    return exists("SELECT 1 FROM $schema.lowcode_api_contract WHERE feature_id = ? AND class_name = ?$filter") {
        setLong(1, featureId)
        setString(2, className)
        if (id != null) setLong(3, id)
    }
}

private fun MetadataSession.validateOperation(
    operation: JsonNode,
    index: Int,
    operationCodes: MutableSet<String>,
    errors: MutableList<String>,
) {
    if (!operation.isObject) {
        errors += "operations[$index] 必须是 JSON 对象"
        return
    }
    val prefix = "operations[$index]"
    val code = operation.optionalText("operationCode")
    if (code == null || !CONTRACT_CODE.matches(code)) errors += "$prefix.operationCode 不合法"
    if (code != null && !operationCodes.add(code)) errors += "operationCode 不能重复: $code"
    if (operation.optionalText("name") == null) errors += "$prefix.name 不能为空"
    val operationPath = operation.optionalText("path")
    if (operationPath == null || !operationPath.startsWith('/')) errors += "$prefix.path 必须以 / 开头"
    if ((operation.optionalText("method") ?: "POST") !in HTTP_METHODS) errors += "$prefix.method 不受支持"
    if ((operation.optionalText("transport") ?: "HTTP") !in TRANSPORTS) errors += "$prefix.transport 不受支持"
    val implementation = operation.optionalText("implementation") ?: "GENERATED"
    if (implementation !in IMPLEMENTATIONS) errors += "$prefix.implementation 不受支持"
    operation.optionalText("storedFunctionCode")?.let { functionCode ->
        if (!storedFunctionExists(functionCode)) errors += "$prefix 引用了不存在的函数: $functionCode"
    }
}

private fun MetadataSession.validateAgentExposure(
    command: JsonNode,
    operations: ArrayNode,
    errors: MutableList<String>,
) {
    val exposure = command.objectOrEmpty("agentExposure", mapper).objectOrEmpty("operations", mapper)
    val operationByCode = operations.mapNotNull { item -> item.optionalText("operationCode")?.let { it to item } }.toMap()
    exposure.properties().forEach { entry ->
        val operationCode = entry.key
        val value = entry.value
        val operation = operationByCode[operationCode]
        if (operation == null) {
            errors += "Agent 暴露操作 $operationCode 不存在"
            return@forEach
        }
        val confirmation = exposureValue(value)
        if (confirmation !in EXPOSURES) errors += "Agent 暴露操作 $operationCode 的确认策略不合法"
        if ((operation.optionalText("implementation") ?: "GENERATED") != "GENERATED" ||
            (operation.optionalText("transport") ?: "HTTP") != "HTTP"
        ) {
            errors += "Agent 暴露操作 $operationCode 必须是平台生成的 HTTP 操作"
        }
        if (operation.booleanOrDefault("authenticated", true) && operation.optionalText("permission") == null) {
            errors += "Agent 暴露操作 $operationCode 必须配置权限标识"
        }
    }
}

private fun canonicalAgentExposure(command: JsonNode): ObjectNode {
    val mapper = tools.jackson.module.kotlin.jacksonObjectMapper()
    val source = command.objectOrEmpty("agentExposure", mapper).objectOrEmpty("operations", mapper)
    val operations = mapper.createObjectNode()
    source.properties().forEach { entry ->
        val code = entry.key
        val value = entry.value
        operations.putObject(code).put("confirmation", exposureValue(value))
    }
    return mapper.createObjectNode().set("operations", operations)
}

private fun exposureValue(value: JsonNode): String = when {
    value.isString -> value.asString()
    value.isObject -> value.optionalText("confirmation") ?: "REQUIRED"
    else -> "REQUIRED"
}

private fun java.sql.ResultSet.toContract(mapper: tools.jackson.databind.ObjectMapper): ObjectNode = mapper.createObjectNode().apply {
    put("id", getLong("id"))
    put("featureId", getLong("feature_id"))
    put("featurePackageName", getString("package_name"))
    put("packageName", getString("package_name"))
    put("contributorId", getString("contributor_id"))
    put("contractCode", getString("contract_code"))
    put("name", getString("name"))
    put("className", getString("class_name"))
    put("path", getString("path"))
    put("status", getInt("status"))
    put("version", getInt("version"))
    putNullable("description", getString("description"))
    set("operations", mapper.readArray(getString("operations")))
    putNode("agentExposure", mapper.createObjectNode().apply {
        putNode("operations", mapper.readObject(getString("agent_exposure"))[
            "operations"
        ]?.let { source ->
            mapper.createObjectNode().apply {
                source.properties().forEach { entry -> put(entry.key, exposureValue(entry.value)) }
            }
        } ?: mapper.createObjectNode())
    })
}
