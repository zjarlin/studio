/*
 * 页面表单回填实现：按字段动态生成 Schema，模型与提示词来自可配置的智能体定义。
 */
package site.addzero.biz.system.agent.formfill

import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.AgentDefinition
import site.addzero.biz.system.agent.definition.AgentDefinitionProvider
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.definition.structured.StructuredOutputAgent
import site.addzero.biz.system.agent.definition.structured.StructuredOutputRequest
import site.addzero.biz.system.agent.provider.AgentProviderConnectionProvider
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException
import tools.jackson.module.kotlin.jacksonObjectMapper

@Single
internal class PageFormFillServiceImpl(
    private val definitionProvider: AgentDefinitionProvider,
    private val connectionProvider: AgentProviderConnectionProvider,
    private val structuredOutputAgent: StructuredOutputAgent,
) : PageFormFillService {
    override suspend fun fill(request: PageFormFillRequest): PageFormFillResponse {
        val formKey = request.formKey.trim()
        val userInput = request.userInput.trim()
        if (formKey.isEmpty()) {
            throw ValidationException("表单标识不能为空")
        }
        if (userInput.isEmpty()) {
            throw ValidationException("请输入要回填的内容")
        }
        val fillable = request.fields.filter { field ->
            val name = field.field.trim()
            name.isNotEmpty() && !field.readonly && !field.disabled
        }
        if (fillable.isEmpty()) {
            throw ValidationException("当前表单没有可回填字段")
        }

        val definition = definitionProvider.findEnabled(PAGE_FORM_FILL_AGENT_CODE)
            ?: throw NotFoundException("结构化输出配置不存在：$PAGE_FORM_FILL_AGENT_CODE")
        val connection = connectionProvider.current()
        // 模型以智能体定义为准；前端的 modelConfigId 仅作调用方上下文，不是模型编码。
        val modelId = definition.modelCode
        val result = structuredOutputAgent.execute(
            connection = connection,
            request = StructuredOutputRequest(
                messages = emptyList(),
                input = objectMapper.writeValueAsString(buildInputPayload(formKey, request, userInput)),
                modelId = modelId,
                instructions = buildInstructions(definition, request, fillable),
                output = buildOutput(formKey, fillable),
            ),
            observer = {},
        )
        return normalize(result.output, fillable, modelId)
    }
}

internal fun buildInputPayload(
    formKey: String,
    request: PageFormFillRequest,
    userInput: String,
): Map<String, Any?> = linkedMapOf(
    "formKey" to formKey,
    "formName" to request.formName,
    "userInput" to userInput,
    "currentValues" to request.currentValues,
    "fields" to request.fields.map { field ->
        linkedMapOf(
            "field" to field.field,
            "label" to field.label,
            "type" to field.type,
            "required" to field.required,
            "readonly" to field.readonly,
            "disabled" to field.disabled,
            "description" to field.description,
            "options" to field.options.map { option ->
                linkedMapOf(
                    "label" to option.label,
                    "value" to option.value,
                    "aliases" to option.aliases,
                )
            },
        )
    },
)

internal fun buildInstructions(
    definition: AgentDefinition,
    request: PageFormFillRequest,
    fillable: List<PageFormField>,
): String = buildString {
    append(definition.instructions.trim())
    append(
        """


        当前表单：${request.formName}（$PAGE_FORM_FILL_AGENT_CODE=${
            request.formKey.trim()
        }）。
        只允许输出下列字段，字段名必须完全一致：
        """.trimIndent(),
    )
    append('\n')
    fillable.forEach { field ->
        append("- ")
        append(field.field)
        field.label?.takeIf(String::isNotBlank)?.let { append("（$it）") }
        field.type?.takeIf(String::isNotBlank)?.let { append(" 类型 $it") }
        if (field.required) append(" 必填")
        field.description?.takeIf(String::isNotBlank)?.let { append(" 说明：$it") }
        if (field.options.isNotEmpty()) {
            val options = field.options.joinToString("、") { option ->
                val label = option.label ?: option.value?.toString().orEmpty()
                "$label=${option.value}"
            }
            append(" 可选值：$options")
        }
        append('\n')
    }
    append(
        """

        规则：
        1. 用户已经给出且字段当前值有效的部分必须原样保留，不要改写无关字段。
        2. 无法从输入中确定字段时，不要臆造，直接省略该字段。
        3. 枚举或选项字段必须返回选项给定的 value，不要返回展示文案。
        4. 数值与布尔字段返回对应类型；数组字段返回数组；其余为字符串。
        """.trimIndent(),
    )
}

internal fun buildOutput(
    formKey: String,
    fillable: List<PageFormField>,
): AgentStructuredOutput = AgentStructuredOutput(
    name = "page_form_fill",
    description = "根据自然语言回填 $formKey 页面的表单字段。",
    schema = mapOf(
        "type" to "object",
        "properties" to fillable.associate { field -> field.field to fieldSchema(field) },
        // strict 模式要求所有属性都出现在 required 中，未确定的字段用 null 表达。
        "required" to fillable.map(PageFormField::field),
        "additionalProperties" to false,
    ),
)

private fun fieldSchema(field: PageFormField): Map<String, Any?> {
    val description = listOfNotNull(
        field.label?.takeIf(String::isNotBlank),
        field.description?.takeIf(String::isNotBlank),
    ).joinToString("。")
    val base = when (field.type?.lowercase()) {
        "integer", "int", "long" -> mapOf("type" to "integer")
        "number", "double", "float", "decimal" -> mapOf("type" to "number")
        "boolean", "bool" -> mapOf("type" to "boolean")
        "array" -> mapOf("type" to "array", "items" to mapOf("type" to "string"))
        else -> mapOf("type" to "string")
    }
    return base + mapOf(
        "type" to listOf(base.getValue("type"), NULL_TYPE),
        "description" to description,
    )
}

internal fun normalize(
    raw: Map<String, Any?>,
    fillable: List<PageFormField>,
    modelId: String,
): PageFormFillResponse {
    val byName = fillable.associateBy { field -> field.field }
    val values = linkedMapOf<String, Any?>()
    val warnings = linkedMapOf<String, String>()
    raw.forEach { (name, value) ->
        val field = byName[name] ?: return@forEach
        if (value == null) return@forEach
        val coerced = coerce(field, value)
        if (coerced == null) {
            warnings[name] = "${field.label ?: name} 的值无法解析，已跳过"
            return@forEach
        }
        values[name] = coerced
    }
    return PageFormFillResponse(
        values = values,
        filledFields = values.keys.toList(),
        warnings = warnings.values.toList(),
        provider = AGENT_PROVIDER,
        model = modelId,
    )
}

private fun coerce(field: PageFormField, value: Any?): Any? {
    if (value == null) return null
    // 选项字段可能返回展示文案（如“16 米高压釜”），先用别名映射回稳定值再按类型归一。
    val resolved = resolveOption(field, value)
    return when (field.type?.lowercase()) {
        "integer", "int", "long" -> when (resolved) {
            // 平台把 Long 序列化为字符串（保护 ID 精度），普通整数保持 Int 才能作为数字下发。
            is Number -> narrowInteger(resolved.toLong())
            is String -> resolved.trim().toLongOrNull()?.let(::narrowInteger)
            else -> null
        }
        "number", "double", "float", "decimal" -> when (resolved) {
            is Number -> resolved.toDouble()
            is String -> resolved.trim().toDoubleOrNull()
            else -> null
        }
        "boolean", "bool" -> when (resolved) {
            is Boolean -> resolved
            is String -> resolved.trim().toBooleanStrictOrNull()
            else -> null
        }
        "array" -> when (resolved) {
            is List<*> -> resolved
            is String -> resolved.split(',').map(String::trim).filter(String::isNotEmpty)
            else -> null
        }
        else -> when (resolved) {
            is String -> resolved
            is Number, is Boolean -> resolved.toString()
            else -> null
        }
    }
}

/** 把模型返回的展示文案或别名映射回选项稳定值。 */
private fun resolveOption(field: PageFormField, value: Any?): Any? {
    if (field.options.isEmpty()) return value
    val text = value?.toString() ?: return value
    val matched = field.options.firstOrNull { option ->
        option.value?.toString() == text ||
            option.label == text ||
            option.aliases.any { alias -> alias == text }
    } ?: return value
    return matched.value ?: value
}

private fun narrowInteger(value: Long): Any =
    if (value in Int.MIN_VALUE.toLong()..Int.MAX_VALUE.toLong()) value.toInt() else value

private val objectMapper = jacksonObjectMapper()

private const val PAGE_FORM_FILL_AGENT_CODE = "pageFormFill"
private const val AGENT_PROVIDER = "openai"
private const val NULL_TYPE = "null"
