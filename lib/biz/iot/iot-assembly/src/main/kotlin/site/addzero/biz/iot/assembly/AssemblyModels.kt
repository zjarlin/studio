package site.addzero.biz.iot.assembly

import site.addzero.iot.runtime.ActionBinding
import site.addzero.iot.runtime.EventBinding

enum class AssemblyKind { PRODUCT, DEVICE }
data class AssemblyOwner(val kind: AssemblyKind, val id: String)
data class ModelDocumentView(val id: String, val key: String, val version: Int, val title: String, val document: String, val referenceCount: Int = 0)
data class ModelPublishInput(val key: String, val document: String)
data class ProductAssemblyInput(val productId: String, val expectedRevision: String)
/**
 * 装配里的一个组件实例。
 *
 * 组件本身是组件库里「一种协议 + 一个物模型」的定义（[catalogId]）；这里只记录
 * 这台设备装了哪一个、第几个实例（[instanceKey] 自动生成）、接哪条现场连接。
 * [key]/[title]/[modelId]/[protocol] 由组件库派生后回填，客户端不必也不应手填。
 */
data class ComponentConfiguration(
    val id: String? = null,
    val catalogId: String? = null,
    val key: String,
    val instanceKey: String,
    val title: String,
    val modelId: String,
    val protocol: AssemblyProtocolConfiguration? = null,
    val connectionId: String? = null,
)

/**
 * 协议模板：只保存型号固有的协议与点位映射，不保存现场端点或凭据。
 *
 * 同一个结构既用于「本体」（点位键不带前缀，对应 [AssemblyConfiguration.protocol]），
 * 也用于「部件」（点位键带 `组件键.实例键.` 前缀）。单体资产只需要本体，不必虚构组件。
 */
data class AssemblyProtocolConfiguration(
    val driverId: String,
    val protocolCode: String,
    val properties: List<ProtocolPointConfiguration> = emptyList(),
)

/** 协议模板中的一个点位映射；key 是物模型里的属性键，不含组件前缀。 */
data class ProtocolPointConfiguration(
    val key: String,
    val readAddress: String? = null,
    val writeAddress: String? = null,
    val scale: Double = 1.0,
    val offset: Double = 0.0,
)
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
    /** 自定义点类型：白皮书 §5.7.7 支持在预定义点类型之外声明点类型。默认按 NUMERIC 处理。 */
    val pointType: String = DEFAULT_POINT_TYPE,
    /** 自定义点参数：白皮书 §5.7.7 支持任意添加参数。键值对，值可为标量或数组。 */
    val parameters: Map<String, Any?> = emptyMap(),
    /**
     * 历史保存精度（百分数，白皮书 §5.2.5）：按变量设置，控制历史数据压缩率。
     * 为空或非正数表示不压缩，逐点保存。
     */
    val historyPrecision: Double? = null,
)

/** 预定义点类型：模拟量、开关量、累加量（白皮书 §5.7.7 列出的常用类型子集）。 */
enum class PointType(val code: String) {
    NUMERIC("NUMERIC"),
    DIGITAL("DIGITAL"),
    COUNTER("COUNTER"),
}

const val DEFAULT_POINT_TYPE = "NUMERIC"

/** 自定义参数的类型：整型、浮点型、字符串型，以及白皮书额外要求的枚举与复选。 */
enum class ParameterType(val code: String) {
    INT("INT"),
    FLOAT("FLOAT"),
    STRING("STRING"),
    ENUM("ENUM"),
    MULTI("MULTI"),
}

/** 持久化在属性绑定 configuration 中的自定义点类型、参数与历史保存精度载体。 */
data class PointConfiguration(
    val pointType: String = DEFAULT_POINT_TYPE,
    val parameters: Map<String, Any?> = emptyMap(),
    /** 历史保存精度（百分数，白皮书 §5.2.5）；为空表示不压缩。 */
    val historyPrecision: Double? = null,
)

/** 一个自定义参数的声明；用于校验装配提交的参数取值。 */
data class PointParameterDefinition(
    val code: String,
    val type: ParameterType,
    val required: Boolean = false,
    val enumValues: List<String> = emptyList(),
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
    /** 本体协议：装配自身（不含部件）的协议与型号点位模板。 */
    val protocol: AssemblyProtocolConfiguration? = null,
    /** 设备本体绑定的现场连接；产品模板必须为空。 */
    val connectionId: String? = null,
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
