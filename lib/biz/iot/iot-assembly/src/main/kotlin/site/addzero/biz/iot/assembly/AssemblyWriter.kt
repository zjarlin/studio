package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.model.ThingModels
import site.addzero.platform.core.ValidationException
import java.sql.Connection

@Single
class AssemblyWriter(
    private val database: AssemblyDatabase,
    private val models: ModelDocumentStore,
    private val reader: AssemblyReader,
    private val client: DeviceClient,
    private val catalog: ComponentCatalog,
) {
    fun save(owner: AssemblyOwner, input: AssemblyConfiguration): AssemblyView = database.transaction { save(it, owner, input) }

    fun stop(owner: AssemblyOwner): AssemblyView = database.transaction { connection ->
        val node = database.owner(connection, owner, lock = true)
        connection.execute("UPDATE iot_assembly_state SET enabled=false,revision=revision+1,updated_at=${connection.nowSql} WHERE owner_id=?", node)
        reader.view(connection, owner, node)
    }

    fun applyProduct(owner: AssemblyOwner, input: ProductAssemblyInput): AssemblyView = database.transaction { connection ->
        require(owner.kind == AssemblyKind.DEVICE) { "产品模板只能应用到设备" }
        val source = reader.view(connection, AssemblyOwner(AssemblyKind.PRODUCT, input.productId),
            database.owner(connection, AssemblyOwner(AssemblyKind.PRODUCT, input.productId)))
        require(source.configuration.connections.isEmpty()) { "该产品仍有旧现场连接，请先完成组件模板迁移，不能复制端点或凭据" }
        val configuration = source.configuration.copy(
            expectedRevision = input.expectedRevision, productId = input.productId, enabled = false,
            components = source.configuration.components.map { it.copy(id = null, connectionId = null) },
            connections = emptyList(), properties = emptyList(), actions = emptyList(), events = emptyList(),
            // 本体协议随模板复制，现场连接由设备自己绑定。
            connectionId = null,
        )
        save(connection, owner, configuration)
    }

    private fun save(connection: Connection, owner: AssemblyOwner, requested: AssemblyConfiguration): AssemblyView {
        connection.lockAggregate("iot.assembly.graph")
        val node = database.owner(connection, owner, lock = true)
        val current = reader.view(connection, owner, node)
        if (current.revision != requested.expectedRevision) throw ValidationException("装配已被修改，请刷新后重试")
        // 组件实例由组件库派生键、标题、物模型与协议模板；客户端只提交勾选了哪些组件。
        val resolved = requested.copy(components = catalog.resolve(connection, requested.components))
        val input = assemblyProtocols(owner.kind, resolved, client.protocols()) { id ->
            models.get(connection, id.nodeId()).document
        }
        if (current.revision == "0") connection.execute("UPDATE iot_node SET tenant_id=? WHERE id=? AND tenant_id IS NULL", database.tenantId, node)
        val model = input.modelId?.let { models.get(connection, it.nodeId()) }
        val product = input.productId?.let {
            require(owner.kind == AssemblyKind.DEVICE) { "只有设备可以关联产品" }
            database.owner(connection, AssemblyOwner(AssemblyKind.PRODUCT, it))
        }
        require(!input.enabled || owner.kind == AssemblyKind.DEVICE) { "产品模板不能启用实际设备采集" }
        require(!input.enabled || product != null) { "启用采集前请指定产品" }
        val previous = interactions(connection, node)
        connection.singleLink(node, model?.id?.nodeId(), "MODEL")
        connection.singleLink(node, product, "PRODUCT")
        val components = database.saveComponents(connection, node, input.components, models)
        val owners = listOfNotNull(model?.let { AssemblyModelOwner(node, "", ThingModels.parse(it.document)) }) + components
        val connectionIds = database.saveConnections(connection, node, input.connections)
        bindComponentConnections(connection, components, input.components, connectionIds)
        database.saveInteractions(connection, node, owners, previous, input, connectionIds)
        val coreConnection = input.connectionId?.let { requireNotNull(connectionIds[it]) { "本体连接不在当前装配中" } }
        connection.execute("""INSERT INTO iot_assembly_state(owner_id,revision,enabled,protocol_configuration,connection_id) VALUES (?,1,?,?,?)
            ON CONFLICT(owner_id) DO UPDATE SET revision=iot_assembly_state.revision+1,enabled=EXCLUDED.enabled,
            protocol_configuration=EXCLUDED.protocol_configuration,connection_id=EXCLUDED.connection_id,updated_at=${connection.nowSql}""",
            node, input.enabled, input.protocol?.let { database.mapper.writeValueAsString(it) }, coreConnection)
        val saved = reader.view(connection, owner, node)
        if (owners.isNotEmpty()) {
            val plan = reader.plan(saved)
            val protocols = client.protocols().associateBy { it.driverId }
            saved.configuration.connections.forEach { configured ->
                val protocol = protocols[configured.driverId]
                require(!input.enabled || !configured.enabled || protocol?.code == configured.protocolCode) { "驱动未安装或协议不匹配：${configured.name}" }
                if (input.enabled && configured.enabled) {
                    val points = plan.configuration.properties.filter { it.connectionId == configured.id }.flatMap { point ->
                        listOfNotNull(point.readAddress?.let { DeviceAddress("${point.key}.read", it) }, point.writeAddress?.let { DeviceAddress("${point.key}.write", it) })
                    }
                    client.validate(DeviceConnection(configured.connectionString, configured.driverId, configured.timeoutMillis), points)
                }
            }
            require(!input.enabled || plan.configuration.properties.any { it.readAddress != null && saved.configuration.connections.any { connection -> connection.id == it.connectionId && connection.enabled } }) { "启用采集前请配置至少一个可读点位和启用的连接" }
        } else require(!input.enabled && input.properties.isEmpty() && input.actions.isEmpty() && input.events.isEmpty()) { "请先配置物模型" }
        return saved
    }
}
