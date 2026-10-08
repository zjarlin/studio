package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

/** 新建表单中由名称自动派生拼音标识的字段绑定。 */
internal data class IdentifierBinding(val target: String, val source: String)

/** 业务标识采用名称拼音；主键、序列号等非业务键不自动推导。 */
internal fun resolveIdentifierBindings(model: LowcodeModelMeta, fields: List<LowcodeFieldMeta>): List<IdentifierBinding> {
    val route = model.routeConfig ?: return emptyList()
    val strings = fields.filter { it.kotlinType in setOf("String", "kotlin.String") && !it.serialized }
    val defaults = if (route.autoIdentifier && strings.any { it.fieldCode == "name" }) {
        strings.asSequence()
            .filter { it.fieldCode != "id" && it.fieldCode != "name" && it.createWritable }
            .filter { it.key || it.fieldCode in setOf("identifier", "code") || it.fieldCode.endsWith("Key") }
            .associate { it.fieldCode to "name" }
    } else {
        emptyMap()
    }
    return (defaults + route.identifierSources).toSortedMap().mapNotNull { (target, source) ->
        if (source == null) return@mapNotNull null
        require(listOf(target, source).all { it.matches(FRONTEND_FIELD_NAME) }) {
            "identifierSources 包含非法字段名: $target"
        }
        require(target != source && strings.any { it.fieldCode == target && it.createWritable } && strings.any { it.fieldCode == source }) {
            "identifierSources.$target 必须指向不同的字符串名称字段，且目标必须可创建"
        }
        IdentifierBinding(target, source)
    }
}

private val FRONTEND_FIELD_NAME = Regex("[A-Za-z_$][A-Za-z0-9_$]*")

/** 生成拼音转换、输入联动与打开表单时的重置逻辑。 */
internal fun renderIdentifierState(bindings: List<IdentifierBinding>): String {
    if (bindings.isEmpty()) return ""
    val flags = bindings.joinToString(", ") { "${it.target}: false" }
    val updates = bindings.joinToString("\n\n") { binding ->
        """
        |const updateIdentifier${binding.target} = () => {
        |  if (identifierSuppress.value || formType.value !== 'create' || identifierManual.${binding.target}) return
        |  formData.value.${binding.target} = toPinyinIdentifier(formData.value.${binding.source})
        |}
        |
        |watch(() => formData.value.${binding.source}, updateIdentifier${binding.target}, { flush: 'sync' })
        """.trimMargin()
    }
    val resets = bindings.joinToString("\n") { binding ->
        """
        |  identifierManual.${binding.target} = Boolean(formData.value.${binding.target})
        |  if (formType.value === 'create' && !identifierManual.${binding.target}) {
        |    formData.value.${binding.target} = toPinyinIdentifier(formData.value.${binding.source})
        |  }
        """.trimMargin()
    }
    return """
        |const identifierManual = reactive({ $flags })
        |const identifierSuppress = ref(false)
        |const toPinyinIdentifier = (value: unknown): string => {
        |  const words = pinyin(String(value ?? ''), { toneType: 'none', type: 'array' })
        |    .flatMap((word) => word.split(/[^a-zA-Z0-9]+/)).filter(Boolean)
        |  const identifier = words.map((word, index) => index === 0
        |    ? word.charAt(0).toLowerCase() + word.slice(1)
        |    : word.charAt(0).toUpperCase() + word.slice(1)).join('')
        |  return /^\d/.test(identifier) ? '_' + identifier : identifier
        |}
        |
        |$updates
        |
        |const resetIdentifiers = () => {
        |$resets
        |}
    """.trimMargin()
}
