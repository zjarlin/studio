package site.addzero.iot.model

enum class ThingDocumentKind { MODEL, DESCRIPTION }
enum class InteractionKind { PROPERTY, ACTION, EVENT }

data class ThingDefinition(
    val id: String?,
    val title: String,
    val kind: ThingDocumentKind,
    val document: String,
    val interactions: List<ThingInteraction>,
    val submodels: List<ThingModelLink>,
)

data class ThingInteraction(
    val key: String,
    val title: String,
    val kind: InteractionKind,
    val schema: String,
    val readable: Boolean = false,
    val writable: Boolean = false,
    val unit: String? = null,
    val inputSchema: String? = null,
    val outputSchema: String? = null,
)

data class ThingModelLink(val href: String, val instanceName: String?)
data class ThingComponent(val key: String, val instanceKey: String, val model: ThingDefinition) {
    init {
        require(key.matches(Regex("[A-Za-z_][A-Za-z0-9_-]{0,63}"))) { "组件键格式不合法" }
        require(instanceKey.matches(Regex("[A-Za-z_][A-Za-z0-9_-]{0,63}"))) { "组件实例键格式不合法" }
    }
    val prefix: String get() = "$key.$instanceKey"
}

data class EffectiveThing(val interactions: List<ThingInteraction>) {
    val properties: List<ThingInteraction> get() = interactions.filter { it.kind == InteractionKind.PROPERTY }
    val actions: List<ThingInteraction> get() = interactions.filter { it.kind == InteractionKind.ACTION }
    val events: List<ThingInteraction> get() = interactions.filter { it.kind == InteractionKind.EVENT }
}
