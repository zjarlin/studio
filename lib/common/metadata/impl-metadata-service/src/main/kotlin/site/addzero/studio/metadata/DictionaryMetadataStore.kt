package site.addzero.studio.metadata

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import java.sql.ResultSet

private val DICTIONARY_CODE = Regex("[a-z][A-Za-z0-9_.-]*")
private val ENUM_CLASS_NAME = Regex("[A-Z][A-Za-z0-9_]*")
private val ENUM_NAME = Regex("[A-Z][A-Z0-9_]*")

internal fun MetadataSession.dictionaryList(request: JsonNode): List<ObjectNode> {
    val ownerModelId = request.optionalLong("ownerModelId")
    val keyword = request.optionalText("keyword")
    val predicates = buildList {
        ownerModelId?.let { add("dictionary.owner_model_id = ?") }
        keyword?.let { add("concat_ws(' ', dictionary.dictionary_code, dictionary.name, model.model_code) ILIKE ?") }
    }
    val where = predicates.takeIf { it.isNotEmpty() }?.joinToString(" AND ", prefix = "WHERE ").orEmpty()
    val sql = """
        SELECT dictionary.id, dictionary.owner_model_id, model.model_code, dictionary.dictionary_code,
               dictionary.name, dictionary.generate_enum, dictionary.enum_class_name,
               dictionary.enum_storage, dictionary.status
        FROM $schema.lowcode_dictionary dictionary
        INNER JOIN $schema.lowcode_model model ON model.id = dictionary.owner_model_id
        $where
        ORDER BY dictionary.dictionary_code
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        var index = 1
        ownerModelId?.let { statement.setLong(index++, it) }
        keyword?.let { statement.setString(index, "%$it%") }
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) add(rows.toDictionary(mapper))
            }
        }
    }
}

internal fun MetadataSession.dictionaryDetail(id: Long): ObjectNode {
    val sql = """
        SELECT dictionary.id, dictionary.owner_model_id, model.model_code, dictionary.dictionary_code,
               dictionary.name, dictionary.generate_enum, dictionary.enum_class_name,
               dictionary.enum_storage, dictionary.status
        FROM $schema.lowcode_dictionary dictionary
        INNER JOIN $schema.lowcode_model model ON model.id = dictionary.owner_model_id
        WHERE dictionary.id = ?
    """.trimIndent()
    val dictionary = connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows ->
            if (!rows.next()) notFound("字典不存在: $id")
            rows.toDictionary(mapper)
        }
    }
    dictionary.putNode("items", dictionaryItems(id))
    return dictionary
}

internal fun MetadataSession.validateDictionary(command: JsonNode): MetadataValidationResult {
    val errors = mutableListOf<String>()
    val ownerModelId = runCatching { command.requiredLong("ownerModelId") }
        .getOrElse { cause ->
            errors += cause.message ?: "ownerModelId 不合法"
            return MetadataValidationResult(false, errors)
        }
    requireEditableModel(ownerModelId)
    val dictionaryCode = command.optionalText("dictionaryCode")
    if (dictionaryCode == null || !DICTIONARY_CODE.matches(dictionaryCode)) {
        errors += "dictionaryCode 必须使用小驼峰或点分标识"
    }
    if (command.optionalText("name") == null) {
        errors += "字典名称不能为空"
    }
    val generateEnum = command.booleanOrDefault("generateEnum", false)
    val items = command.arrayOrEmpty("items", mapper)
    val enumClassName = command.optionalText("enumClassName")
    if (generateEnum) {
        if (enumClassName == null || !ENUM_CLASS_NAME.matches(enumClassName)) {
            errors += "生成枚举时 enumClassName 必须是合法 Kotlin 类型名"
        }
        if (items.size() == 0) errors += "生成枚举时至少需要一个字典项"
        val enumNames = items.mapNotNull { it.optionalText("enumName") }
        if (enumNames.size != items.size() || enumNames.any { !ENUM_NAME.matches(it) }) {
            errors += "生成枚举时每个字典项都必须配置大写枚举常量名"
        }
        if (enumNames.distinct().size != enumNames.size) errors += "字典项枚举常量名不能重复"
        if (command.optionalText("enumStorage") == "ORDINAL" && items.any { it.optionalText("value")?.toIntOrNull()?.let { value -> value >= 0 } != true }) {
            errors += "ORDINAL 字典的值必须是非负整数"
        }
    }
    val values = items.mapNotNull { it.optionalText("value") }
    if (values.size != items.size() || values.any(String::isEmpty)) errors += "字典项值和标签不能为空"
    if (values.distinct().size != values.size) errors += "字典项值不能重复"
    val id = command.optionalLong("id")
    if (id != null) requireEditableDictionary(id)
    if (dictionaryCode != null && hasOtherDictionary(id, dictionaryCode)) errors += "dictionaryCode 已存在: $dictionaryCode"
    return MetadataValidationResult(errors.isEmpty(), errors.distinct())
}

internal fun MetadataSession.saveDictionary(command: JsonNode): ObjectNode {
    val validation = validateDictionary(command)
    if (!validation.valid) badRequest(validation.errors.joinToString("；"))
    val ownerModelId = command.requiredLong("ownerModelId")
    val id = command.optionalLong("id")
    val savedId = if (id == null) insertDictionary(command, ownerModelId) else {
        updateDictionary(id, command, ownerModelId)
        connection.prepareStatement("DELETE FROM $schema.lowcode_dictionary_item WHERE dictionary_id = ?").use { statement ->
            statement.setLong(1, id)
            statement.executeUpdate()
        }
        id
    }
    insertDictionaryItems(savedId, command.arrayOrEmpty("items", mapper))
    return dictionaryDetail(savedId)
}

internal fun MetadataSession.deleteDictionaries(ids: List<Long>): Boolean {
    ids.forEach { id ->
        requireEditableDictionary(id)
        if (!deleteById("lowcode_dictionary", id)) notFound("字典不存在: $id")
    }
    return true
}

private fun MetadataSession.requireEditableModel(id: Long) {
    val sql = """
        SELECT definition.code
        FROM $schema.lowcode_model model
        INNER JOIN $schema.library_feature feature ON feature.id = model.feature_id
        INNER JOIN $schema.library_definition library ON library.id = feature.library_id
        INNER JOIN $schema.lowcode_definition definition ON definition.id = library.id
        WHERE model.id = ?
    """.trimIndent()
    val contributor = connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows -> if (rows.next()) rows.getString(1) else null }
    } ?: notFound("模型不存在: $id")
    requireEditable(contributor)
}

private fun MetadataSession.requireEditableDictionary(id: Long) {
    val sql = "SELECT owner_model_id FROM $schema.lowcode_dictionary WHERE id = ?"
    val ownerModelId = connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, id)
        statement.executeQuery().use { rows -> if (rows.next()) rows.getLong(1) else null }
    } ?: notFound("字典不存在: $id")
    requireEditableModel(ownerModelId)
}

private fun MetadataSession.insertDictionary(command: JsonNode, ownerModelId: Long): Long {
    val sql = """
        INSERT INTO $schema.lowcode_dictionary
            (owner_model_id, dictionary_code, name, generate_enum, enum_class_name, enum_storage, status)
        VALUES (?, ?, ?, ?, ?, ?, 1)
        RETURNING id
    """.trimIndent()
    return connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, ownerModelId)
        statement.setString(2, command.requiredText("dictionaryCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setBoolean(4, command.booleanOrDefault("generateEnum", false))
        statement.setString(5, command.optionalText("enumClassName"))
        statement.setString(6, command.optionalText("enumStorage") ?: "NAME")
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun MetadataSession.updateDictionary(id: Long, command: JsonNode, ownerModelId: Long) {
    val sql = """
        UPDATE $schema.lowcode_dictionary
        SET owner_model_id = ?, dictionary_code = ?, name = ?, generate_enum = ?,
            enum_class_name = ?, enum_storage = ?, status = 1, update_time = CURRENT_TIMESTAMP
        WHERE id = ?
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, ownerModelId)
        statement.setString(2, command.requiredText("dictionaryCode"))
        statement.setString(3, command.requiredText("name"))
        statement.setBoolean(4, command.booleanOrDefault("generateEnum", false))
        statement.setString(5, command.optionalText("enumClassName"))
        statement.setString(6, command.optionalText("enumStorage") ?: "NAME")
        statement.setLong(7, id)
        if (statement.executeUpdate() != 1) notFound("字典不存在: $id")
    }
}

private fun MetadataSession.insertDictionaryItems(dictionaryId: Long, items: ArrayNode) {
    val sql = """
        INSERT INTO $schema.lowcode_dictionary_item
            (dictionary_id, order_no, value, label, enum_name, status)
        VALUES (?, ?, ?, ?, ?, 1)
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        items.forEachIndexed { index, item ->
            statement.setLong(1, dictionaryId)
            statement.setInt(2, item.intOrDefault("orderNo", index + 1))
            statement.setString(3, item.requiredText("value"))
            statement.setString(4, item.requiredText("label"))
            statement.setString(5, item.optionalText("enumName"))
            statement.addBatch()
        }
        statement.executeBatch()
    }
}

private fun MetadataSession.dictionaryItems(dictionaryId: Long): ArrayNode {
    val result = mapper.createArrayNode()
    val sql = """
        SELECT id, order_no, value, label, enum_name, status
        FROM $schema.lowcode_dictionary_item
        WHERE dictionary_id = ? AND status = 1
        ORDER BY order_no, id
    """.trimIndent()
    connection.prepareStatement(sql).use { statement ->
        statement.setLong(1, dictionaryId)
        statement.executeQuery().use { rows ->
            while (rows.next()) {
                result.add(mapper.createObjectNode().apply {
                    put("id", rows.getLong("id"))
                    put("orderNo", rows.getInt("order_no"))
                    put("value", rows.getString("value"))
                    put("label", rows.getString("label"))
                    putNullable("enumName", rows.getString("enum_name"))
                    put("status", rows.getInt("status"))
                })
            }
        }
    }
    return result
}

private fun MetadataSession.hasOtherDictionary(id: Long?, code: String): Boolean {
    val idFilter = if (id == null) "" else "AND id <> ?"
    return exists("SELECT 1 FROM $schema.lowcode_dictionary WHERE dictionary_code = ? $idFilter") {
        setString(1, code)
        if (id != null) setLong(2, id)
    }
}

private fun ResultSet.toDictionary(mapper: tools.jackson.databind.ObjectMapper): ObjectNode = mapper.createObjectNode().apply {
    put("id", getLong("id"))
    put("ownerModelId", getLong("owner_model_id"))
    put("ownerModelCode", getString("model_code"))
    put("dictionaryCode", getString("dictionary_code"))
    put("name", getString("name"))
    put("generateEnum", getBoolean("generate_enum"))
    putNullable("enumClassName", getString("enum_class_name"))
    put("enumStorage", getString("enum_storage"))
    put("status", getInt("status"))
}
