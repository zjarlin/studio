/*
 * Responses 兼容接口的确定性请求解析与参数校验，不负责执行模型调用。
 */
package site.addzero.biz.system.agent.response

import site.addzero.biz.system.agent.context.AgentContextResourceReference
import site.addzero.biz.system.agent.context.AgentContextSnapshotCreateRequest
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

/** 将未类型化 JSON 请求收敛为已校验的 Responses 领域模型。 */
object AgentResponseProtocol {
    fun parseCreateRequest(root: JsonNode): AgentResponseCreateRequest {
        root.requireObject(null)
        root.rejectUnknownFields(CREATE_REQUEST_FIELDS, null)

        val model = root.requiredText("model")
        val input = parseInput(root["input"])
        val instructions = root.optionalText("instructions")
        val metadata = parseMetadata(root["metadata"], "metadata")
        val stream = root.optionalBoolean("stream") ?: false
        val background = root.optionalBoolean("background") ?: false
        val reasoning = parseReasoning(root["reasoning"])
        val text = parseText(root["text"])
        val tools = parseTools(root["tools"])
        val toolChoice = parseToolChoice(root["tool_choice"])
        validateToolSelection(tools, toolChoice)
        val parallelToolCalls = root.optionalBoolean("parallel_tool_calls") ?: true
        val maxToolCalls = root.optionalPositiveInt("max_tool_calls")
        val previousResponseId = root.optionalOpaqueId("previous_response_id", RESPONSE_ID_PREFIX)
        val conversation = parseConversation(root["conversation"])
        val store = root.optionalBoolean("store") ?: true

        if (previousResponseId != null && conversation != null) {
            throw invalidRequest(
                message = "conversation and previous_response_id cannot be used together",
                param = "previous_response_id",
                code = "mutually_exclusive_parameters",
            )
        }
        if (stream && background) {
            throw invalidRequest(
                message = "background mode cannot be streamed",
                param = "stream",
                code = "mutually_exclusive_parameters",
            )
        }
        if (background && !store) {
            throw invalidRequest(
                message = "background mode requires store=true",
                param = "store",
                code = "invalid_parameter",
            )
        }

        return AgentResponseCreateRequest(
            model = model,
            input = input,
            instructions = instructions,
            metadata = metadata,
            stream = stream,
            background = background,
            reasoning = reasoning,
            text = text,
            tools = tools,
            toolChoice = toolChoice,
            parallelToolCalls = parallelToolCalls,
            maxToolCalls = maxToolCalls,
            previousResponseId = previousResponseId,
            conversation = conversation,
            store = store,
        )
    }

    fun parseConversationCreateRequest(root: JsonNode): AgentConversationCreateRequest {
        root.requireObject(null)
        root.rejectUnknownFields(CONVERSATION_CREATE_FIELDS, null)
        val metadata = parseMetadata(root["metadata"], "metadata")
        val items = root["items"]?.let { node ->
            if (!node.isArray) {
                throw invalidRequest("items must be an array", "items")
            }
            node.toList().onEachIndexed(::validateInputItem)
        }.orEmpty()
        return AgentConversationCreateRequest(metadata = metadata, items = items)
    }

    fun parseContextSnapshotCreateRequest(root: JsonNode): AgentContextSnapshotCreateRequest {
        root.requireObject(null)
        root.rejectUnknownFields(CONTEXT_SNAPSHOT_FIELDS, null)
        val scene = root.requiredText("scene")
        if (scene.length > MAX_SCENE_LENGTH) {
            throw invalidRequest("scene is too long", "scene")
        }
        val resourceRefs = root["resource_refs"]?.let(::parseResourceReferences).orEmpty()
        return AgentContextSnapshotCreateRequest(
            scene = scene,
            resourceRefs = resourceRefs,
            draft = root["draft"]?.takeUnless { value -> value.isNull },
            state = root["state"]?.takeUnless { value -> value.isNull },
        )
    }

    fun extractUserText(input: AgentResponseInput): String = when (input) {
        is AgentResponseInput.Text -> input.value.trim()
        is AgentResponseInput.Items -> input.value
            .asReversed()
            .firstNotNullOfOrNull(::extractUserMessageText)
            .orEmpty()
            .trim()
    }

    private fun parseInput(node: JsonNode?): AgentResponseInput {
        if (node == null || node.isNull) {
            throw invalidRequest("input is required", "input", "missing_required_parameter")
        }
        if (node.isString) {
            return AgentResponseInput.Text(node.stringValue())
        }
        if (!node.isArray) {
            throw invalidRequest("input must be a string or an array", "input")
        }
        val items = node.toList()
        items.forEachIndexed(::validateInputItem)
        return AgentResponseInput.Items(items)
    }

    private fun validateInputItem(index: Int, node: JsonNode) {
        val param = "input[$index]"
        node.requireObject(param)
        val explicitType = node["type"]
        val type = when {
            explicitType?.isString == true -> explicitType.stringValue()
            node["role"]?.isString == true -> "message"
            else -> throw invalidRequest(
                "input item type is required",
                "$param.type",
                "missing_required_parameter",
            )
        }
        if (type !in SUPPORTED_INPUT_ITEM_TYPES) {
            throw invalidRequest("input item type '$type' is not supported", "$param.type", "unsupported_parameter")
        }
        when (type) {
            "message" -> validateMessage(node, param)
            "function_call" -> {
                node.requiredText("call_id", param)
                node.requiredText("name", param)
                node.requiredText("arguments", param)
            }

            "function_call_output" -> {
                node.requiredText("call_id", param)
                if (node["output"] == null || node["output"].isNull) {
                    throw invalidRequest("function call output is required", "$param.output", "missing_required_parameter")
                }
            }

            "item_reference" -> node.requiredText("id", param)
        }
    }

    private fun validateMessage(node: JsonNode, param: String) {
        val role = node.requiredText("role", param)
        if (role !in MESSAGE_ROLES) {
            throw invalidRequest("unsupported message role '$role'", "$param.role")
        }
        val content = node["content"]
        if (content == null || content.isNull || (!content.isString && !content.isArray)) {
            throw invalidRequest("message content must be a string or an array", "$param.content")
        }
    }

    private fun parseReasoning(node: JsonNode?): AgentResponseReasoningConfig? {
        if (node == null || node.isNull) {
            return null
        }
        node.requireObject("reasoning")
        node.rejectUnknownFields(REASONING_FIELDS, "reasoning")
        val effort = node.optionalText("effort", "reasoning")
        if (effort != null && effort !in REASONING_EFFORTS) {
            throw invalidRequest("unsupported reasoning effort '$effort'", "reasoning.effort")
        }
        val summary = node.optionalText("summary", "reasoning")
        if (summary != null && summary !in REASONING_SUMMARIES) {
            throw invalidRequest("unsupported reasoning summary '$summary'", "reasoning.summary")
        }
        if (summary != null) {
            throw invalidRequest(
                "reasoning summaries are not supported",
                "reasoning.summary",
                "unsupported_parameter",
            )
        }
        return AgentResponseReasoningConfig(effort = effort, summary = summary)
    }

    private fun parseText(node: JsonNode?): AgentResponseTextConfig {
        if (node == null || node.isNull) {
            return AgentResponseTextConfig()
        }
        node.requireObject("text")
        node.rejectUnknownFields(TEXT_FIELDS, "text")
        val format = node["format"]?.takeUnless { value -> value.isNull } ?: return AgentResponseTextConfig()
        format.requireObject("text.format")
        val type = format.requiredText("type", "text.format")
        if (type !in TEXT_FORMAT_TYPES) {
            throw invalidRequest("unsupported text format '$type'", "text.format.type", "unsupported_parameter")
        }
        val allowedFields = if (type == "json_schema") JSON_SCHEMA_FORMAT_FIELDS else BASIC_TEXT_FORMAT_FIELDS
        format.rejectUnknownFields(allowedFields, "text.format")
        if (type == "json_schema") {
            format.requiredText("name", "text.format")
            format.optionalText("description", "text.format")
            format.optionalBoolean("strict", "text.format")
            val schema = format["schema"]
            if (schema == null || !schema.isObject) {
                throw invalidRequest("json_schema format requires an object schema", "text.format.schema")
            }
        }
        return AgentResponseTextConfig(format)
    }

    private fun parseTools(node: JsonNode?): List<AgentResponseFunctionTool> {
        if (node == null || node.isNull) {
            return emptyList()
        }
        if (!node.isArray) {
            throw invalidRequest("tools must be an array", "tools")
        }
        return node.mapIndexed { index, tool -> parseTool(tool, index) }
    }

    private fun parseTool(node: JsonNode, index: Int): AgentResponseFunctionTool {
        val param = "tools[$index]"
        node.requireObject(param)
        val type = node.requiredText("type", param)
        if (type != "function") {
            throw invalidRequest("tool type '$type' is not supported", "$param.type", "unsupported_parameter")
        }
        node.rejectUnknownFields(FUNCTION_TOOL_FIELDS, param)
        val name = node.requiredText("name", param)
        if (!FUNCTION_NAME_PATTERN.matches(name)) {
            throw invalidRequest("function name is invalid", "$param.name")
        }
        val parameters = node["parameters"]
        if (parameters == null || !parameters.isObject) {
            throw invalidRequest("function parameters must be an object schema", "$param.parameters")
        }
        return AgentResponseFunctionTool(
            name = name,
            description = node.optionalText("description", param),
            parameters = parameters,
            strict = node.optionalBoolean("strict", param) ?: false,
        )
    }

    private fun parseToolChoice(node: JsonNode?): JsonNode {
        if (node == null || node.isNull) {
            return AUTO_TOOL_CHOICE
        }
        if (node.isString) {
            val value = node.stringValue()
            if (value !in TOOL_CHOICE_VALUES) {
                throw invalidRequest("unsupported tool_choice '$value'", "tool_choice")
            }
            return node
        }
        node.requireObject("tool_choice")
        val type = node.requiredText("type", "tool_choice")
        if (type !in TOOL_CHOICE_TYPES) {
            throw invalidRequest("unsupported tool_choice type '$type'", "tool_choice.type")
        }
        when (type) {
            "function" -> {
                node.rejectUnknownFields(FUNCTION_TOOL_CHOICE_FIELDS, "tool_choice")
                node.requiredText("name", "tool_choice")
            }

            "allowed_tools" -> {
                node.rejectUnknownFields(ALLOWED_TOOLS_CHOICE_FIELDS, "tool_choice")
                val mode = node.requiredText("mode", "tool_choice")
                if (mode !in ALLOWED_TOOLS_MODES) {
                    throw invalidRequest("unsupported allowed_tools mode '$mode'", "tool_choice.mode")
                }
                val tools = node["tools"]
                if (tools == null || !tools.isArray || tools.isEmpty) {
                    throw invalidRequest(
                        "allowed_tools tools must be a non-empty array",
                        "tool_choice.tools",
                        "missing_required_parameter",
                    )
                }
                tools.forEachIndexed { index, tool ->
                    val param = "tool_choice.tools[$index]"
                    tool.requireObject(param)
                    tool.rejectUnknownFields(ALLOWED_TOOL_REFERENCE_FIELDS, param)
                    if (tool.requiredText("type", param) != "function") {
                        throw invalidRequest("only function tools are supported", "$param.type")
                    }
                    tool.requiredText("name", param)
                }
            }
        }
        return node
    }

    private fun validateToolSelection(
        tools: List<AgentResponseFunctionTool>,
        toolChoice: JsonNode,
    ) {
        val duplicateNames = tools.groupingBy(AgentResponseFunctionTool::name)
            .eachCount()
            .filterValues { count -> count > 1 }
            .keys
        if (duplicateNames.isNotEmpty()) {
            throw invalidRequest(
                "tool names must be unique: ${duplicateNames.sorted().joinToString()}",
                "tools",
                "duplicate_tool_name",
            )
        }
        val declared = tools.mapTo(linkedSetOf(), AgentResponseFunctionTool::name)
        if (toolChoice.isString) {
            if (toolChoice.stringValue() == "required" && declared.isEmpty()) {
                throw invalidRequest("tool_choice required needs at least one tool", "tool_choice")
            }
            return
        }
        val selected = when (toolChoice["type"]?.stringValue()) {
            "function" -> setOf(toolChoice["name"].stringValue())
            "allowed_tools" -> toolChoice["tools"].mapTo(linkedSetOf()) { item -> item["name"].stringValue() }
            else -> emptySet()
        }
        val undeclared = selected - declared
        if (undeclared.isNotEmpty()) {
            throw invalidRequest(
                "tool_choice references undeclared functions: ${undeclared.sorted().joinToString()}",
                if (toolChoice["type"]?.stringValue() == "function") "tool_choice.name" else "tool_choice.tools",
                "invalid_tool_choice",
            )
        }
    }

    private fun parseConversation(node: JsonNode?): AgentResponseConversationReference? {
        if (node == null || node.isNull) {
            return null
        }
        val id = when {
            node.isString -> node.stringValue()
            node.isObject -> {
                node.rejectUnknownFields(CONVERSATION_REFERENCE_FIELDS, "conversation")
                node.requiredText("id", "conversation")
            }

            else -> throw invalidRequest("conversation must be an id or an object", "conversation")
        }
        if (!id.startsWith(CONVERSATION_ID_PREFIX)) {
            throw invalidRequest("conversation id is invalid", "conversation")
        }
        return AgentResponseConversationReference(id)
    }

    private fun parseMetadata(node: JsonNode?, param: String): Map<String, String> {
        if (node == null || node.isNull) {
            return emptyMap()
        }
        node.requireObject(param)
        val values = node.properties().associate { entry ->
            if (!entry.value.isString) {
                throw invalidRequest("metadata values must be strings", "$param.${entry.key}")
            }
            if (entry.key.length > MAX_METADATA_KEY_LENGTH) {
                throw invalidRequest("metadata key is too long", "$param.${entry.key}")
            }
            val value = entry.value.stringValue()
            if (value.length > MAX_METADATA_VALUE_LENGTH) {
                throw invalidRequest("metadata value is too long", "$param.${entry.key}")
            }
            entry.key to value
        }
        if (values.size > MAX_METADATA_ITEMS) {
            throw invalidRequest("metadata cannot contain more than $MAX_METADATA_ITEMS items", param)
        }
        return values
    }

    private fun parseResourceReferences(node: JsonNode): List<AgentContextResourceReference> {
        if (!node.isArray) {
            throw invalidRequest("resource_refs must be an array", "resource_refs")
        }
        return node.mapIndexed { index, reference ->
            val param = "resource_refs[$index]"
            reference.requireObject(param)
            reference.rejectUnknownFields(RESOURCE_REFERENCE_FIELDS, param)
            AgentContextResourceReference(
                type = reference.requiredText("type", param),
                id = reference.requiredText("id", param),
            )
        }
    }

    private fun extractUserMessageText(node: JsonNode): String? {
        val role = node["role"]?.takeIf { value -> value.isString }?.stringValue()
        val type = node["type"]?.takeIf { value -> value.isString }?.stringValue()
        if (role != "user" || type != null && type != "message") {
            return null
        }
        val content = node["content"] ?: return null
        if (content.isString) {
            return content.stringValue()
        }
        if (!content.isArray) {
            return null
        }
        return content.mapNotNull { part ->
            val partType = part["type"]?.takeIf { value -> value.isString }?.stringValue()
            if (partType == "input_text" || partType == "text") {
                part["text"]?.takeIf { value -> value.isString }?.stringValue()
            } else {
                null
            }
        }.joinToString("\n")
    }

    private fun JsonNode.requireObject(param: String?) {
        if (!isObject) {
            throw invalidRequest("request value must be an object", param)
        }
    }

    private fun JsonNode.rejectUnknownFields(allowed: Set<String>, parent: String?) {
        val unknown = properties().map { entry -> entry.key }.firstOrNull { name -> name !in allowed } ?: return
        val param = parent?.let { value -> "$value.$unknown" } ?: unknown
        throw invalidRequest("parameter '$param' is not supported", param, "unsupported_parameter")
    }

    private fun JsonNode.requiredText(name: String, parent: String? = null): String {
        val param = parent?.let { value -> "$value.$name" } ?: name
        val node = get(name)
        if (node == null || !node.isString || node.stringValue().isBlank()) {
            throw invalidRequest("$param is required and must be a non-empty string", param, "missing_required_parameter")
        }
        return node.stringValue()
    }

    private fun JsonNode.optionalText(name: String, parent: String? = null): String? {
        val node = get(name) ?: return null
        if (node.isNull) {
            return null
        }
        val param = parent?.let { value -> "$value.$name" } ?: name
        if (!node.isString) {
            throw invalidRequest("$param must be a string", param)
        }
        return node.stringValue()
    }

    private fun JsonNode.optionalBoolean(name: String, parent: String? = null): Boolean? {
        val node = get(name) ?: return null
        if (node.isNull) {
            return null
        }
        val param = parent?.let { value -> "$value.$name" } ?: name
        if (!node.isBoolean) {
            throw invalidRequest("$param must be a boolean", param)
        }
        return node.booleanValue()
    }

    private fun JsonNode.optionalPositiveInt(name: String): Int? {
        val node = get(name) ?: return null
        if (node.isNull) {
            return null
        }
        if (!node.isIntegralNumber || !node.canConvertToInt() || node.intValue() <= 0) {
            throw invalidRequest("$name must be a positive integer", name)
        }
        return node.intValue()
    }

    private fun JsonNode.optionalOpaqueId(name: String, prefix: String): String? {
        val value = optionalText(name) ?: return null
        if (!value.startsWith(prefix)) {
            throw invalidRequest("$name is invalid", name)
        }
        return value
    }

    private fun invalidRequest(
        message: String,
        param: String?,
        code: String = "invalid_parameter",
    ): AgentResponseProtocolException = AgentResponseProtocolException(message, param, code)

    private val AUTO_TOOL_CHOICE = JsonMapper.builder().build().readTree("\"auto\"")
    private val CREATE_REQUEST_FIELDS = setOf(
        "model",
        "input",
        "instructions",
        "metadata",
        "stream",
        "background",
        "reasoning",
        "text",
        "tools",
        "tool_choice",
        "parallel_tool_calls",
        "max_tool_calls",
        "previous_response_id",
        "conversation",
        "store",
    )
    private val CONVERSATION_CREATE_FIELDS = setOf("metadata", "items")
    private val CONTEXT_SNAPSHOT_FIELDS = setOf("scene", "resource_refs", "draft", "state")
    private val CONVERSATION_REFERENCE_FIELDS = setOf("id")
    private val RESOURCE_REFERENCE_FIELDS = setOf("type", "id")
    private val REASONING_FIELDS = setOf("effort", "summary")
    private val TEXT_FIELDS = setOf("format")
    private val BASIC_TEXT_FORMAT_FIELDS = setOf("type")
    private val JSON_SCHEMA_FORMAT_FIELDS = setOf("type", "name", "description", "schema", "strict")
    private val FUNCTION_TOOL_FIELDS = setOf("type", "name", "description", "parameters", "strict")
    private val SUPPORTED_INPUT_ITEM_TYPES = setOf(
        "message",
        "function_call",
        "function_call_output",
        "reasoning",
        "item_reference",
    )
    private val MESSAGE_ROLES = setOf("user", "assistant", "system", "developer")
    private val REASONING_EFFORTS = setOf("none", "minimal", "low", "medium", "high", "xhigh")
    private val REASONING_SUMMARIES = setOf("auto", "concise", "detailed")
    private val TEXT_FORMAT_TYPES = setOf("text", "json_object", "json_schema")
    private val TOOL_CHOICE_VALUES = setOf("none", "auto", "required")
    private val TOOL_CHOICE_TYPES = setOf("function", "allowed_tools")
    private val FUNCTION_TOOL_CHOICE_FIELDS = setOf("type", "name")
    private val ALLOWED_TOOLS_CHOICE_FIELDS = setOf("type", "mode", "tools")
    private val ALLOWED_TOOL_REFERENCE_FIELDS = setOf("type", "name")
    private val ALLOWED_TOOLS_MODES = setOf("auto", "required")
    private val FUNCTION_NAME_PATTERN = Regex("^[A-Za-z0-9_-]{1,64}$")
    private const val RESPONSE_ID_PREFIX = "resp_"
    private const val CONVERSATION_ID_PREFIX = "conv_"
    private const val MAX_METADATA_ITEMS = 16
    private const val MAX_METADATA_KEY_LENGTH = 64
    private const val MAX_METADATA_VALUE_LENGTH = 512
    private const val MAX_SCENE_LENGTH = 128
}
