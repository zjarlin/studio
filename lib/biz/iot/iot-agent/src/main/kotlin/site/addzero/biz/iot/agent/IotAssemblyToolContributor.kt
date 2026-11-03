/*
 * 把 IoT 采集装配的读取、连接与点位配置、设备操作和遥测查询暴露成 Agent 工具。
 * 写操作全部要求模型显式确认，避免自然语言误改生产设备配置。
 */
package site.addzero.biz.iot.agent

import ai.koog.agents.core.tools.SimpleTool
import ai.koog.agents.core.tools.ToolRegistry
import ai.koog.serialization.typeToken
import kotlinx.serialization.Serializable
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyKind
import site.addzero.biz.iot.assembly.AssemblyOwner
import site.addzero.biz.iot.assembly.AssemblyReader
import site.addzero.biz.iot.assembly.AssemblyConfiguration
import site.addzero.biz.iot.assembly.AssemblyWriter
import site.addzero.biz.iot.assembly.ConnectionConfiguration
import site.addzero.biz.iot.assembly.DeviceOperationInput
import site.addzero.biz.iot.assembly.DeviceOperations
import site.addzero.biz.iot.assembly.ModelDocumentStore
import site.addzero.biz.iot.assembly.ModelPublishInput
import site.addzero.biz.iot.assembly.PropertyConfiguration
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.iot.device.DeviceClient
import site.addzero.biz.system.agent.tool.AgentExecutionContext
import site.addzero.biz.system.agent.tool.AgentToolConfirmation
import site.addzero.biz.system.agent.tool.AgentToolPolicy
import site.addzero.biz.system.agent.tool.ToolRegistryContributor
import site.addzero.biz.system.agent.tool.generated.dto.AgentToolSet
import java.time.Duration
import java.time.Instant

/** IoT 采集装配相关工具的统一贡献者。 */
@Single
class IotAssemblyToolContributor(
    private val reader: AssemblyReader,
    private val writer: AssemblyWriter,
    private val operations: DeviceOperations,
    private val queries: TelemetryQueries,
    private val models: ModelDocumentStore,
    private val client: DeviceClient,
) : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry {
            tool(IotGetAssemblyTool(reader))
            tool(IotGetConnectionStatusTool(queries))
            tool(IotQueryLatestValuesTool(queries))
            tool(IotQueryHistoryTool(queries))
            tool(IotReadDeviceTool(operations))
            tool(IotSaveAssemblyTool(writer))
            tool(IotExecuteDeviceOperationTool(operations))
            tool(IotListModelsTool(models))
            tool(IotPublishModelTool(models))
            tool(IotBindPointsTool(reader, writer))
            tool(IotListDriversTool(client))
        },
        policies = iotAssemblyToolPolicies(),
    )

    companion object {
        const val ASSEMBLY_SCENE = "iot.assembly"
        const val TOOL_GET_ASSEMBLY = "iot_get_assembly"
        const val TOOL_GET_CONNECTION_STATUS = "iot_get_connection_status"
        const val TOOL_QUERY_LATEST_VALUES = "iot_query_latest_values"
        const val TOOL_QUERY_HISTORY = "iot_query_history"
        const val TOOL_READ_DEVICE = "iot_read_device"
        const val TOOL_SAVE_ASSEMBLY = "iot_save_assembly"
        const val TOOL_EXECUTE_DEVICE_OPERATION = "iot_execute_device_operation"
        const val TOOL_LIST_MODELS = "iot_list_models"
        const val TOOL_PUBLISH_MODEL = "iot_publish_model"
        const val TOOL_BIND_POINTS = "iot_bind_points"
        const val TOOL_LIST_DRIVERS = "iot_list_drivers"
    }
}

/** 工具名到权限、确认策略的映射，供贡献者实现与测试共用。 */
internal fun iotAssemblyToolPolicies(): Map<String, AgentToolPolicy> = mapOf(
    IotAssemblyToolContributor.TOOL_GET_ASSEMBLY to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
    IotAssemblyToolContributor.TOOL_GET_CONNECTION_STATUS to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
    IotAssemblyToolContributor.TOOL_QUERY_LATEST_VALUES to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
    IotAssemblyToolContributor.TOOL_QUERY_HISTORY to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
    IotAssemblyToolContributor.TOOL_READ_DEVICE to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
        // 真实读取会访问现场设备，必须由调用方确认。
        confirmation = AgentToolConfirmation.REQUIRED,
    ),
    IotAssemblyToolContributor.TOOL_SAVE_ASSEMBLY to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_WRITE_PERMISSION),
        // 修改采集配置必须由调用方确认。
        confirmation = AgentToolConfirmation.REQUIRED,
    ),
    IotAssemblyToolContributor.TOOL_EXECUTE_DEVICE_OPERATION to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_WRITE_PERMISSION),
        // 下发真实设备操作必须由调用方确认。
        confirmation = AgentToolConfirmation.REQUIRED,
    ),
    IotAssemblyToolContributor.TOOL_LIST_MODELS to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
    IotAssemblyToolContributor.TOOL_PUBLISH_MODEL to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_WRITE_PERMISSION),
        // 发布物模型新版本必须由调用方确认。
        confirmation = AgentToolConfirmation.REQUIRED,
    ),
    IotAssemblyToolContributor.TOOL_BIND_POINTS to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_WRITE_PERMISSION),
        // 批量写入点位地址必须由调用方确认。
        confirmation = AgentToolConfirmation.REQUIRED,
    ),
    IotAssemblyToolContributor.TOOL_LIST_DRIVERS to AgentToolPolicy(
        requiredPermissions = setOf(IOT_DEVICE_READ_PERMISSION),
    ),
)

@Serializable
data class AssemblyOwnerArgs(
    val kind: String,
    val id: String,
)

@Serializable
data class AssemblyStatusArgs(
    val kind: String,
    val id: String,
)

@Serializable
data class LatestValuesArgs(
    val kind: String,
    val id: String,
)

@Serializable
data class HistoryArgs(
    val kind: String,
    val id: String,
    val from: String? = null,
    val to: String? = null,
    val propertyId: String? = null,
    val limit: Int? = null,
)

@Serializable
data class ReadDeviceArgs(
    val kind: String,
    val id: String,
)

@Serializable
data class SaveAssemblyArgs(
    val kind: String,
    val id: String,
    val expectedRevision: String,
    // 用 JSON 字符串承载配置：AssemblyConfiguration 含 device-runtime 领域类型，
    // 不是 @Serializable，直接内嵌会让 Koog 的 schema 生成失败。
    val configuration: String,
)

@Serializable
data class ExecuteDeviceOperationArgs(
    val kind: String,
    val id: String,
    val requestKey: String,
    val expectedRevision: String,
    val operation: String,
    val key: String,
    val value: String? = null,
)

@Serializable
class ListModelsArgs

@Serializable
class ListDriversArgs

@Serializable
data class PublishModelArgs(
    val key: String,
    val document: String,
)

@Serializable
data class PointBindingArg(
    val key: String,
    val connectionId: String,
    val readAddress: String? = null,
    val writeAddress: String? = null,
    val scale: Double? = null,
    val offset: Double? = null,
    val quadratic: Double? = null,
)

@Serializable
data class BindPointsArgs(
    val kind: String,
    val id: String,
    val expectedRevision: String,
    val points: List<PointBindingArg>,
)

private class IotGetAssemblyTool(
    private val reader: AssemblyReader,
) : SimpleTool<AssemblyOwnerArgs>(
    argsType = typeToken<AssemblyOwnerArgs>(),
    name = IotAssemblyToolContributor.TOOL_GET_ASSEMBLY,
    description = "读取产品（PRODUCT）或设备（DEVICE）的完整采集装配：连接、组件、点位绑定与启用状态。",
) {
    override suspend fun execute(args: AssemblyOwnerArgs): String =
        assemblyMapper.writeValueAsString(reader.get(args.toOwner()))
}

private class IotGetConnectionStatusTool(
    private val queries: TelemetryQueries,
) : SimpleTool<AssemblyStatusArgs>(
    argsType = typeToken<AssemblyStatusArgs>(),
    name = IotAssemblyToolContributor.TOOL_GET_CONNECTION_STATUS,
    description = "查询设备或产品各采集连接的最新状态、质量和错误信息。",
) {
    override suspend fun execute(args: AssemblyStatusArgs): String =
        assemblyMapper.writeValueAsString(queries.status(args.toOwner()))
}

private class IotQueryLatestValuesTool(
    private val queries: TelemetryQueries,
) : SimpleTool<LatestValuesArgs>(
    argsType = typeToken<LatestValuesArgs>(),
    name = IotAssemblyToolContributor.TOOL_QUERY_LATEST_VALUES,
    description = "读取设备或产品各属性当前最新采集值、原始值、质量与采集时间。",
) {
    override suspend fun execute(args: LatestValuesArgs): String =
        assemblyMapper.writeValueAsString(queries.latest(args.toOwner()))
}

private class IotQueryHistoryTool(
    private val queries: TelemetryQueries,
) : SimpleTool<HistoryArgs>(
    argsType = typeToken<HistoryArgs>(),
    name = IotAssemblyToolContributor.TOOL_QUERY_HISTORY,
    description = "按时间范围（ISO-8601，缺省最近 1 小时）和可选属性标识查询设备采集历史，默认最多 200 条。",
) {
    override suspend fun execute(args: HistoryArgs): String {
        val end = args.to?.takeIf(String::isNotBlank)?.let(Instant::parse) ?: Instant.now()
        val start = args.from?.takeIf(String::isNotBlank)?.let(Instant::parse) ?: end.minus(DEFAULT_HISTORY_WINDOW)
        require(!start.isAfter(end)) { "from 不能晚于 to" }
        val limit = (args.limit ?: DEFAULT_HISTORY_LIMIT).coerceIn(1, MAX_HISTORY_LIMIT)
        return assemblyMapper.writeValueAsString(
            queries.history(args.toOwner(), start, end, args.propertyId?.takeIf(String::isNotBlank), limit),
        )
    }
}

private class IotReadDeviceTool(
    private val operations: DeviceOperations,
) : SimpleTool<ReadDeviceArgs>(
    argsType = typeToken<ReadDeviceArgs>(),
    name = IotAssemblyToolContributor.TOOL_READ_DEVICE,
    description = "按当前装配配置从现场设备读取一次点位值，不修改设备。",
) {
    override suspend fun execute(args: ReadDeviceArgs): String =
        assemblyMapper.writeValueAsString(operations.preview(args.toOwner()))
}

private class IotSaveAssemblyTool(
    private val writer: AssemblyWriter,
) : SimpleTool<SaveAssemblyArgs>(
    argsType = typeToken<SaveAssemblyArgs>(),
    name = IotAssemblyToolContributor.TOOL_SAVE_ASSEMBLY,
    description = "按乐观锁 revision 保存产品或设备的采集装配配置（连接、组件、点位绑定、启用状态），返回保存后的完整装配。修改前应先用 iot_get_assembly 读取最新 revision。",
) {
    override suspend fun execute(args: SaveAssemblyArgs): String {
        val parsed = assemblyMapper.readValue(args.configuration, AssemblyConfiguration::class.java)
        val configuration = parsed.copy(expectedRevision = args.expectedRevision)
        return assemblyMapper.writeValueAsString(writer.save(args.toOwner(), configuration))
    }
}

private class IotExecuteDeviceOperationTool(
    private val operations: DeviceOperations,
) : SimpleTool<ExecuteDeviceOperationArgs>(
    argsType = typeToken<ExecuteDeviceOperationArgs>(),
    name = IotAssemblyToolContributor.TOOL_EXECUTE_DEVICE_OPERATION,
    description = "对已启用设备下发一次真实操作：WRITE 写点位或 INVOKE 调用动作。requestKey 用于幂等，重复请求返回原记录；操作不会自动重试。",
) {
    override suspend fun execute(args: ExecuteDeviceOperationArgs): String {
        val input = DeviceOperationInput(
            requestKey = args.requestKey,
            expectedRevision = args.expectedRevision,
            key = args.key,
            value = args.value,
        )
        return assemblyMapper.writeValueAsString(
            operations.execute(args.toOwner(), args.operation.trim().uppercase(), input),
        )
    }
}

private class IotListModelsTool(
    private val models: ModelDocumentStore,
) : SimpleTool<ListModelsArgs>(
    argsType = typeToken<ListModelsArgs>(),
    name = IotAssemblyToolContributor.TOOL_LIST_MODELS,
    description = "列出当前可用的物模型（WoT TM）及其版本，供装配组件选择。",
) {
    override suspend fun execute(args: ListModelsArgs): String =
        assemblyMapper.writeValueAsString(models.list())
}

private class IotPublishModelTool(
    private val models: ModelDocumentStore,
) : SimpleTool<PublishModelArgs>(
    argsType = typeToken<PublishModelArgs>(),
    name = IotAssemblyToolContributor.TOOL_PUBLISH_MODEL,
    description = "发布一个物模型（WoT TM）新版本。document 必须是完整的 W3C WoT 物模型 JSON 字符串，key 为模型标识。",
) {
    override suspend fun execute(args: PublishModelArgs): String =
        assemblyMapper.writeValueAsString(models.publish(ModelPublishInput(args.key, args.document)))
}

/** 一次写入多个点位绑定：读取当前装配后合并，不覆盖未提及的属性。 */
private class IotBindPointsTool(
    private val reader: AssemblyReader,
    private val writer: AssemblyWriter,
) : SimpleTool<BindPointsArgs>(
    argsType = typeToken<BindPointsArgs>(),
    name = IotAssemblyToolContributor.TOOL_BIND_POINTS,
    description = "按乐观锁 revision 为产品或设备批量绑定点位地址（读地址、写地址与 a/k/b 换算）。只修改 points 中列出的属性，其余绑定保持不变。",
) {
    override suspend fun execute(args: BindPointsArgs): String {
        val owner = AssemblyOwner(args.kind.toAssemblyKind(), args.id)
        val current = reader.get(owner).configuration.copy(expectedRevision = args.expectedRevision)
        return assemblyMapper.writeValueAsString(writer.save(owner, current.withBindings(args.points)))
    }
}

internal fun AssemblyConfiguration.withBindings(points: List<PointBindingArg>): AssemblyConfiguration {
    val connectionIds = connections.mapNotNull(ConnectionConfiguration::id).toSet()
    val byKey = properties.associateBy(PropertyConfiguration::key).toMutableMap()
    points.forEach { point ->
        require(point.key.isNotBlank()) { "点位属性键不能为空" }
        require(point.connectionId in connectionIds) { "点位 ${point.key} 引用了不存在的连接：${point.connectionId}" }
        val existing = byKey[point.key]
        byKey[point.key] = PropertyConfiguration(
            id = existing?.id,
            key = point.key,
            connectionId = point.connectionId,
            readAddress = point.readAddress ?: existing?.readAddress,
            writeAddress = point.writeAddress ?: existing?.writeAddress,
            scale = point.scale ?: existing?.scale ?: 1.0,
            offset = point.offset ?: existing?.offset ?: 0.0,
            quadratic = point.quadratic ?: existing?.quadratic ?: 0.0,
        )
    }
    return copy(properties = byKey.values.toList())
}

private class IotListDriversTool(
    private val client: DeviceClient,
) : SimpleTool<ListDriversArgs>(
    argsType = typeToken<ListDriversArgs>(),
    name = IotAssemblyToolContributor.TOOL_LIST_DRIVERS,
    description = "列出当前安装的采集协议与驱动目录，含支持能力、连接示例、地址示例和连接参数。配置连接前应先查询。",
) {
    override suspend fun execute(args: ListDriversArgs): String =
        assemblyMapper.writeValueAsString(client.protocols())
}

private fun AssemblyOwnerArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun AssemblyStatusArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun LatestValuesArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun HistoryArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun ReadDeviceArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun SaveAssemblyArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun ExecuteDeviceOperationArgs.toOwner(): AssemblyOwner = AssemblyOwner(kind.toAssemblyKind(), id)

private fun String.toAssemblyKind(): AssemblyKind = when (trim().uppercase()) {
    "PRODUCT" -> AssemblyKind.PRODUCT
    "DEVICE" -> AssemblyKind.DEVICE
    else -> throw IllegalArgumentException("kind 只能是 PRODUCT 或 DEVICE")
}

private val DEFAULT_HISTORY_WINDOW: Duration = Duration.ofHours(1)
private const val DEFAULT_HISTORY_LIMIT = 200
private const val MAX_HISTORY_LIMIT = 1000
private const val IOT_DEVICE_READ_PERMISSION = "GET:/iot/device/**"
private const val IOT_DEVICE_WRITE_PERMISSION = "POST:/iot/device/**"
private const val IOT_PRODUCT_READ_PERMISSION = "GET:/iot/product/**"
private const val IOT_PRODUCT_WRITE_PERMISSION = "POST:/iot/product/**"
