package site.addzero.studio.metadata

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

internal enum class DisplayTextResourceKind(
    val key: String,
    val table: String,
) {
    MODEL("model", "lowcode_model"),
    DTO("dto", "lowcode_dto"),
    CONTRACT("contract", "lowcode_api_contract"),
}

internal data class DisplayTextResource(
    val kind: DisplayTextResourceKind,
    val id: Long,
    val draft: ObjectNode,
)

internal data class DisplayTextTarget(
    val resource: DisplayTextResource,
    val targetKey: String,
    val context: String,
    val value: String,
    val owner: ObjectNode,
    val property: String,
) {
    val rowKey: String = "${resource.kind.key}/${resource.id}/$targetKey"
}

internal fun collectDisplayTextTargets(resource: DisplayTextResource): List<DisplayTextTarget> {
    val collector = DisplayTextTargetCollector(resource)
    return collector.collect()
}

private class DisplayTextTargetCollector(
    private val resource: DisplayTextResource,
) {
    private val targets = mutableListOf<DisplayTextTarget>()

    fun collect(): List<DisplayTextTarget> {
        when (resource.kind) {
            DisplayTextResourceKind.MODEL -> collectModel()
            DisplayTextResourceKind.DTO -> collectDto()
            DisplayTextResourceKind.CONTRACT -> collectContract()
        }
        val unique = linkedMapOf<String, DisplayTextTarget>()
        targets.forEach { target ->
            if (unique.put(target.targetKey, target) != null) {
                badRequest("展示文本目标重复: ${target.targetKey}")
            }
        }
        return unique.values.filter { target ->
            target.value.isEmpty() || needsChineseTranslation(target.value)
        }
    }

    private fun collectModel() {
        val draft = resource.draft
        val modelCode = draft.text("modelCode")
        val modelContext = "模型 $modelCode"
        add(draft, "name", listOf("model", "name"), "$modelContext 的展示名称", false)
        add(draft, "remark", listOf("model", "remark"), "$modelContext 的说明")
        draft.objects("fields").forEachIndexed { index, field ->
            val identity = field.identity("fieldCode", index)
            val context = "$modelContext 字段 ${field.text("fieldCode")}，数据库列 ${field.text("dbColumn")}"
            add(field, "label", listOf("field", identity, "label"), "$context 的注释", false)
            add(field, "remark", listOf("field", identity, "remark"), "$context 的说明")
        }
        draft.objects("queries").forEachIndexed { index, query ->
            val identity = query.identity("queryCode", index)
            add(
                query,
                "label",
                listOf("query", identity, "label"),
                "$modelContext 查询 ${query.text("queryCode")} 的展示名称",
                false,
            )
        }
        draft.objects("relations").forEachIndexed { index, relation ->
            val identity = relation.identity("relationCode", index)
            val target = relation.textOrNull("targetModelCode")?.let { "，目标模型 $it" }.orEmpty()
            add(
                relation,
                "label",
                listOf("relation", identity, "label"),
                "$modelContext 关联 ${relation.text("relationCode")}$target 的注释",
                false,
            )
        }
        collectEntityConfig(draft.objectValue("entityConfig"), modelContext)
        collectRoute(draft, modelContext)
    }

    private fun collectEntityConfig(config: ObjectNode?, modelContext: String) {
        config ?: return
        config.objects("inheritedProperties").forEachIndexed { index, property ->
            val identity = property.identity("name", index)
            add(
                property,
                "description",
                listOf("inherited-property", identity, "description"),
                "$modelContext 继承属性 ${property.text("name")} 的说明",
            )
        }
        collectComputedProperties(config, "formulaProperties", "formula-property", "计算属性", modelContext)
        collectComputedProperties(config, "transientProperties", "transient-property", "瞬态属性", modelContext)
    }

    private fun collectComputedProperties(
        config: ObjectNode,
        collection: String,
        keyPrefix: String,
        label: String,
        modelContext: String,
    ) {
        config.objects(collection).forEachIndexed { index, property ->
            val identity = property.identity("propertyCode", index)
            val context = "$modelContext $label ${property.text("propertyCode")}"
            add(property, "label", listOf(keyPrefix, identity, "label"), "$context 的注释", false)
            add(property, "description", listOf(keyPrefix, identity, "description"), "$context 的说明")
        }
    }

    private fun collectRoute(draft: ObjectNode, modelContext: String) {
        val route = draft.objectValue("routeConfig") ?: return
        add(route, "description", listOf("route", "description"), "$modelContext 路由的说明")
        if (draft.objects("queries").isEmpty()) {
            route.objects("queryFields").forEachIndexed { index, field ->
                val identity = field.identity("propertyName", index, field.textOrNull("parameterName"))
                add(
                    field,
                    "description",
                    listOf("route-query", identity, "description"),
                    "$modelContext 路由查询参数 ${field.text("parameterName")} 的说明",
                )
            }
        }
        collectOperations(route.objects("customOperations"), listOf("route-operation"), modelContext)
        collectNamedSchemas(route.objects("dtoSchemas"), listOf("route-dto-schema"), modelContext)
    }

    private fun collectDto() {
        val draft = resource.draft
        val dtoContext = "DTO ${draft.text("dtoCode")}"
        add(draft, "name", listOf("dto", "name"), "$dtoContext 的中文注释", false)
        add(draft, "description", listOf("dto", "description"), "$dtoContext 的说明")
        val independent = draft.textOrNull("sourceModelCode") == null
        draft.objects("fields").forEachIndexed { index, field ->
            val identity = field.identity("sourcePath", index, field.textOrNull("name"))
            val context = "$dtoContext 字段 ${field.text("name")}"
            add(field, "description", listOf("dto-field", identity, "description"), "$context 的说明", independent)
            field.objectValue("schema")?.let { schema ->
                collectSchemaChildren(schema, listOf("dto-field", identity, "schema"), context)
            }
        }
    }

    private fun collectContract() {
        val draft = resource.draft
        val contractContext = "契约 ${draft.text("contractCode")}"
        add(draft, "name", listOf("contract", "name"), "$contractContext 的展示名称", false)
        add(draft, "description", listOf("contract", "description"), "$contractContext 的说明")
        collectOperations(draft.objects("operations"), listOf("contract-operation"), contractContext)
    }

    private fun collectOperations(
        operations: List<ObjectNode>,
        keyPrefix: List<String>,
        ownerContext: String,
    ) {
        operations.forEachIndexed { index, operation ->
            val identity = operation.identity("operationCode", index)
            val key = keyPrefix + identity
            val context = "$ownerContext 操作 ${operation.text("operationCode")}"
            add(operation, "name", key + "name", "$context 的展示名称", false)
            add(operation, "description", key + "description", "$context 的说明")
            operation.objects("parameters").forEachIndexed { parameterIndex, parameter ->
                collectParameter(parameter, parameterIndex, key + "parameter", context)
            }
            collectBody(operation.objectValue("requestBody"), key + "request", "$context 请求体")
            collectBody(operation.objectValue("responseBody"), key + "response", "$context 响应体")
        }
    }

    private fun collectParameter(
        parameter: ObjectNode,
        index: Int,
        keyPrefix: List<String>,
        operationContext: String,
    ) {
        val identity = parameter.identity("name", index, parameter.textOrNull("location"))
        val key = keyPrefix + identity
        val context = "$operationContext 参数 ${parameter.text("location")}:${parameter.text("name")}"
        add(parameter, "description", key + "description", "$context 的说明")
        parameter.objectValue("schema")?.let { schema -> collectSchemaChildren(schema, key + "schema", context) }
    }

    private fun collectBody(body: ObjectNode?, keyPrefix: List<String>, context: String) {
        body ?: return
        add(body, "description", keyPrefix + "description", "$context 的说明")
        body.objectValue("schema")?.let { schema -> collectSchemaChildren(schema, keyPrefix + "schema", context) }
    }

    private fun collectSchema(schema: ObjectNode, keyPrefix: List<String>, context: String) {
        add(schema, "description", keyPrefix + "description", "$context Schema 的说明")
        collectSchemaChildren(schema, keyPrefix, context)
    }

    private fun collectSchemaChildren(schema: ObjectNode, keyPrefix: List<String>, context: String) {
        schema.objectValue("properties")?.properties()?.forEach { entry ->
            val propertySchema = entry.value as? ObjectNode ?: return@forEach
            collectSchema(
                propertySchema,
                keyPrefix + listOf("property", entry.key),
                "$context Schema 属性 ${entry.key}",
            )
        }
        schema.objectValue("items")?.let { items -> collectSchema(items, keyPrefix + "items", "$context Schema 元素") }
        schema.objects("oneOf").forEachIndexed { index, candidate ->
            collectSchema(candidate, keyPrefix + listOf("one-of", index.toString()), "$context Schema 候选 ${index + 1}")
        }
    }

    private fun collectNamedSchemas(
        schemas: List<ObjectNode>,
        keyPrefix: List<String>,
        ownerContext: String,
    ) {
        schemas.forEach { schema ->
            val schemaName = componentSchemaName(schema)
            val key = keyPrefix + schemaName
            val context = "$ownerContext DTO Schema $schemaName"
            add(schema, "description", key + "description", "$context 的说明")
            schema.objectValue("properties")?.properties()?.forEach { entry ->
                val propertySchema = entry.value as? ObjectNode ?: return@forEach
                collectSchema(propertySchema, key + listOf("property", entry.key), "$context 属性 ${entry.key}")
            }
        }
    }

    private fun componentSchemaName(schema: ObjectNode): String {
        val reference = schema.objectValue("ref")
        val modelCode = reference?.textOrNull("modelCode")
        val dtoCode = reference?.text("dtoCode").orEmpty()
        if (modelCode.isNullOrBlank()) {
            return dtoCode
        }
        return if (dtoCode.isBlank()) "${modelCode}_entity" else "${modelCode}_$dtoCode"
    }

    private fun add(
        owner: ObjectNode,
        property: String,
        keyParts: List<String>,
        context: String,
        allowEmpty: Boolean = true,
    ) {
        val node = owner.get(property)
        if (node != null && !node.isNull && !node.isString) {
            return
        }
        val value = node?.asString()?.takeIf(String::isNotBlank).orEmpty()
        if (value.isEmpty() && !allowEmpty) {
            return
        }
        targets += DisplayTextTarget(
            resource = resource,
            targetKey = keyParts.joinToString("/") { part -> part.urlEncode() },
            context = context,
            value = value,
            owner = owner,
            property = property,
        )
    }
}

internal fun needsChineseTranslation(value: String): Boolean = LATIN_TERM.findAll(value).any { match ->
    match.value.lowercase() !in TECHNICAL_TERMS
}

private fun ObjectNode.identity(codeProperty: String, index: Int, secondary: String? = null): String {
    get("id")?.takeUnless(JsonNode::isNull)?.let { id ->
        if (id.isNumber || id.isString) {
            return "id:${id.asString()}"
        }
    }
    val code = textOrNull(codeProperty)
    if (code != null) {
        return if (secondary.isNullOrBlank()) "code:$code" else "code:$code:$secondary"
    }
    return "index:$index"
}

private fun ObjectNode.text(property: String): String = textOrNull(property).orEmpty()

private fun ObjectNode.textOrNull(property: String): String? = get(property)
    ?.takeUnless(JsonNode::isNull)
    ?.takeIf(JsonNode::isString)
    ?.asString()
    ?.takeIf(String::isNotBlank)

private fun ObjectNode.objectValue(property: String): ObjectNode? = get(property) as? ObjectNode

private fun ObjectNode.objects(property: String): List<ObjectNode> = (get(property) as? ArrayNode)
    ?.mapNotNull { value -> value as? ObjectNode }
    .orEmpty()

private fun String.urlEncode(): String = URLEncoder.encode(this, StandardCharsets.UTF_8).replace("+", "%20")

private val LATIN_TERM = Regex("[A-Za-z][A-Za-z0-9.+#-]*")
private val TECHNICAL_TERMS = setOf(
    "api",
    "dto",
    "excel",
    "http",
    "id",
    "iot",
    "json",
    "kdoc",
    "kotlin",
    "mqtt",
    "openapi",
    "sql",
    "sse",
    "url",
    "websocket",
)
