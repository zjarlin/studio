package site.addzero.biz.iot.assembly

import site.addzero.iot.runtime.ActionBinding
import site.addzero.iot.runtime.EventBinding

enum class AssemblyKind { PRODUCT, DEVICE }
data class AssemblyOwner(val kind: AssemblyKind, val id: String)
data class ModelDocumentView(val id: String, val key: String, val version: Int, val title: String, val document: String)
data class ModelPublishInput(val key: String, val document: String)
data class ProductAssemblyInput(val productId: String, val expectedRevision: String)
data class ComponentConfiguration(val id: String? = null, val key: String, val instanceKey: String, val title: String, val modelId: String)
data class ConnectionConfiguration(
    val id: String? = null,
    val name: String,
    val driverId: String,
    val protocolCode: String,
    val connectionString: String,
    val timeoutMillis: Long = 5000,
    val intervalMillis: Long = 5000,
    val enabled: Boolean = true,
)
data class PropertyConfiguration(
    val id: String? = null,
    val key: String,
    val connectionId: String,
    val readAddress: String? = null,
    val writeAddress: String? = null,
    val scale: Double = 1.0,
    val offset: Double = 0.0,
    val quadratic: Double = 0.0,
)
data class AssemblyConfiguration(
    val expectedRevision: String,
    val modelId: String? = null,
    val productId: String? = null,
    val components: List<ComponentConfiguration> = emptyList(),
    val connections: List<ConnectionConfiguration> = emptyList(),
    val properties: List<PropertyConfiguration> = emptyList(),
    val actions: List<ActionBinding> = emptyList(),
    val events: List<EventBinding> = emptyList(),
    val enabled: Boolean = false,
)
data class AssemblyView(
    val nodeId: String,
    val owner: AssemblyOwner,
    val revision: String,
    val configuration: AssemblyConfiguration,
    val models: List<ModelDocumentView>,
    val interactions: List<InteractionIdentity> = emptyList(),
)
data class InteractionIdentity(val id: String, val key: String, val kind: String)
