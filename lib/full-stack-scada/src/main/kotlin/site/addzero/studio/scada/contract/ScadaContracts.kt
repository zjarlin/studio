package site.addzero.studio.scada.contract

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import site.addzero.studio.contract.PageResult

@Serializable
data class ScadaProjectCreateCommand(
    val projectKey: String,
    val name: String,
    val description: String = "",
    val settings: JsonElement? = null,
)

@Serializable
data class ScadaProjectUpdateCommand(
    val expectedRevision: Long,
    val name: String,
    val description: String = "",
    val settings: JsonElement? = null,
)

@Serializable
data class ScadaProjectView(
    val projectKey: String,
    val revision: Long,
    val name: String,
    val description: String,
    val settings: JsonElement,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class ScadaProjectListItemView(
    val projectKey: String,
    val revision: Long,
    val name: String,
    val description: String,
    val updatedAt: String,
)

@Serializable
data class ScadaScreenSaveCommand(
    val expectedRevision: Long? = null,
    val name: String,
    val width: Int = 1920,
    val height: Int = 1080,
    val background: String = "transparent",
    val document: ScadaScreenDocument,
)

@Serializable
data class ScadaScreenDocument(
    val viewBox: String? = null,
    val rootSvg: String = "",
    val elements: List<ScadaSvgElement> = emptyList(),
    val variables: List<ScadaVariableDefinition> = emptyList(),
)

/** SVG 内通过稳定的 elementId 标识元素，禁止依赖 CSS 选择器或 DOM 路径。 */
@Serializable
data class ScadaSvgElement(
    val elementId: String,
    val name: String = elementId,
    val svg: String = "",
    val dataBindings: List<ScadaDataBinding> = emptyList(),
    val eventBindings: List<ScadaEventBinding> = emptyList(),
    val styleBindings: List<ScadaStyleBinding> = emptyList(),
)

@Serializable
data class ScadaDataBinding(
    val source: ScadaValueSource,
    val target: String = "text",
    val expression: String? = null,
    val format: String? = null,
    val fallback: JsonElement? = null,
)

@Serializable
data class ScadaValueSource(
    val kind: ScadaValueSourceKind,
    val projectKey: String? = null,
    val variableKey: String? = null,
    val deviceId: String? = null,
    val propertyKey: String? = null,
    val expression: String? = null,
)

@Serializable
enum class ScadaValueSourceKind {
    VARIABLE,
    DEVICE_PROPERTY,
    EXPRESSION,
}

@Serializable
data class ScadaStyleBinding(
    val property: String,
    val source: ScadaValueSource,
    val mapping: Map<String, String> = emptyMap(),
    val fallback: String? = null,
)

@Serializable
data class ScadaEventBinding(
    val event: ScadaEventType,
    val actions: List<ScadaAction> = emptyList(),
)

@Serializable
enum class ScadaEventType {
    LOAD,
    CLICK,
    DOUBLE_CLICK,
    POINTER_DOWN,
    POINTER_UP,
    POINTER_HOLD,
    CHANGE,
    ENTER,
    LEAVE,
    TIMER,
}

@Serializable
data class ScadaAction(
    val type: ScadaActionType,
    val target: String? = null,
    val source: ScadaValueSource? = null,
    val value: JsonElement? = null,
    val expression: String? = null,
    val flowKey: String? = null,
    val screenKey: String? = null,
    val message: String? = null,
    val delayMillis: Long? = null,
)

@Serializable
enum class ScadaActionType {
    WRITE_DEVICE,
    SET_VARIABLE,
    RUN_FLOW,
    OPEN_SCREEN,
    SHOW_MESSAGE,
    HTTP_REQUEST,
    DELAY,
}

@Serializable
data class ScadaVariableDefinition(
    val variableKey: String,
    val name: String = variableKey,
    val type: ScadaVariableType = ScadaVariableType.STRING,
    val initialValue: JsonElement? = null,
    val persist: Boolean = false,
)

@Serializable
enum class ScadaVariableType {
    STRING,
    NUMBER,
    BOOLEAN,
    JSON,
}

@Serializable
data class ScadaScreenView(
    val screenKey: String,
    val projectKey: String,
    val revision: Long,
    val name: String,
    val width: Int,
    val height: Int,
    val background: String,
    val document: ScadaScreenDocument,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class ScadaScreenListItemView(
    val screenKey: String,
    val projectKey: String,
    val revision: Long,
    val name: String,
    val width: Int,
    val height: Int,
    val updatedAt: String,
)

@Serializable
data class ScadaFlowSaveCommand(
    val expectedRevision: Long? = null,
    val name: String,
    val enabled: Boolean = false,
    val document: ScadaFlowDocument,
)

@Serializable
data class ScadaFlowDocument(
    val nodes: List<ScadaFlowNode> = emptyList(),
    val connections: List<ScadaFlowConnection> = emptyList(),
    val variables: List<ScadaVariableDefinition> = emptyList(),
)

@Serializable
data class ScadaFlowNode(
    val nodeId: String,
    val type: ScadaFlowNodeType,
    val name: String = nodeId,
    val positionX: Double = 0.0,
    val positionY: Double = 0.0,
    val config: JsonElement? = null,
)

@Serializable
enum class ScadaFlowNodeType {
    INJECT,
    INTERVAL,
    CONDITION,
    FUNCTION,
    DEVICE_READ,
    DEVICE_WRITE,
    DELAY,
    LOG,
    WS_OUT,
    SCREEN_ACTION,
}

@Serializable
data class ScadaFlowConnection(
    val connectionId: String,
    val fromNodeId: String,
    val fromPort: String = "out",
    val toNodeId: String,
    val toPort: String = "in",
)

@Serializable
data class ScadaFlowView(
    val flowKey: String,
    val projectKey: String,
    val revision: Long,
    val name: String,
    val enabled: Boolean,
    val document: ScadaFlowDocument,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class ScadaFlowListItemView(
    val flowKey: String,
    val projectKey: String,
    val revision: Long,
    val name: String,
    val enabled: Boolean,
    val nodeCount: Int,
    val updatedAt: String,
)

@Serializable
data class ScadaVariableWriteCommand(
    val value: JsonElement? = null,
    val quality: String = "GOOD",
)

@Serializable
data class ScadaVariableView(
    val projectKey: String,
    val variableKey: String,
    val value: JsonElement? = null,
    val quality: String,
    val updatedAt: String,
)

@Serializable
data class ScadaRunFlowCommand(
    val input: Map<String, JsonElement> = emptyMap(),
)

@Serializable
data class ScadaFlowRunView(
    val runId: String,
    val flowKey: String,
    val state: String,
    val outputs: Map<String, JsonElement> = emptyMap(),
    val logs: List<ScadaFlowRunLog> = emptyList(),
)

@Serializable
data class ScadaFlowRunLog(
    val nodeId: String,
    val level: String,
    val message: String,
    val timestamp: String,
)

@Serializable
data class ScadaRunLogView(
    val id: Long,
    val projectKey: String,
    val flowKey: String? = null,
    val nodeId: String? = null,
    val level: String,
    val message: String,
    val payload: JsonElement? = null,
    val createdAt: String,
)

@Serializable
data class ScadaProjectPageView(
    val rows: List<ScadaProjectListItemView>,
    val totalRowCount: Long,
    val totalPageCount: Long,
)

@Serializable
data class ScadaScreenPageView(
    val rows: List<ScadaScreenListItemView>,
    val totalRowCount: Long,
    val totalPageCount: Long,
)

@Serializable
data class ScadaFlowPageView(
    val rows: List<ScadaFlowListItemView>,
    val totalRowCount: Long,
    val totalPageCount: Long,
)

@Serializable
data class ScadaRealtimeMessage(
    val type: String,
    val projectKey: String,
    val variableKey: String? = null,
    val value: JsonElement? = null,
    val quality: String? = null,
    val timestamp: Long,
)

internal fun <T, R> PageResult<T>.mapRows(transform: (T) -> R): PageResult<R> = PageResult(
    rows = rows.map(transform),
    totalRowCount = totalRowCount,
    totalPageCount = totalPageCount,
)
