package site.addzero.iot.simulation.nodes

import org.eclipse.milo.opcua.sdk.server.*
import org.eclipse.milo.opcua.sdk.server.nodes.UaObjectNode
import org.eclipse.milo.opcua.sdk.server.nodes.UaVariableNode
import org.eclipse.milo.opcua.stack.core.NodeIds
import org.eclipse.milo.opcua.stack.core.security.*
import org.eclipse.milo.opcua.stack.core.types.builtin.*
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned.*
import org.eclipse.milo.opcua.stack.core.types.enumerated.MessageSecurityMode
import org.eclipse.milo.opcua.stack.transport.server.tcp.*
import site.addzero.iot.simulation.*
import java.util.UUID
import java.util.concurrent.TimeUnit

internal class NodeDevice private constructor(private val config: SimulationConfiguration) : RunningSimulation() {
    private val types = config.points.associate { it.identifier to NodeValue(it) }
    private val nodes = mutableMapOf<String, UaVariableNode>()
    private val spaces = mutableMapOf<Int, NodeSpace>()
    private var server: OpcUaServer? = null
    override var connectionString = ""; private set

    private fun open(options: SimulatorRuntimeOptions) {
        val port = config.availablePort()
        val quarantine = MemoryCertificateQuarantine()
        val advertisedHost = if (config.host == "0.0.0.0") "127.0.0.1" else config.host
        val endpoint = EndpointConfig.newBuilder().setBindAddress(config.host).setHostname(advertisedHost)
            .setCertificate(NodeIdentity.certificate)
            .setBindPort(port).setPath("/simulator").setSecurityPolicy(SecurityPolicy.None).setSecurityMode(MessageSecurityMode.None)
            .addTokenPolicy(OpcUaServerConfig.USER_TOKEN_POLICY_ANONYMOUS).build()
        val settings = OpcUaServerConfig.builder().setApplicationUri("urn:device-simulator")
            .setApplicationName(LocalizedText("Device Simulator")).setProductUri("urn:device-simulator")
            .setEndpoints(setOf(endpoint)).setCertificateManager(DefaultCertificateManager(quarantine)).build()
        val created = OpcUaServer(settings) { OpcTcpServerTransport(OpcTcpServerTransportConfig.newBuilder().build()) }.also { server = it }
        val addresses = config.points.map { it.address } + config.actions.flatMap { listOf(it.objectAddress, it.methodAddress) } + config.events.map { it.sourceAddress }.filter { it != "i=2253" }
        val indexes = addresses.map { NodeId.parse(it).namespaceIndex.toInt().also { n -> require(n in 2..32) { "模拟节点使用 ns=2 至 ns=32" } } }
        for (index in 2..indexes.max()) spaces[index] = NodeSpace(created, index).also { it.startup() }
        config.points.forEach { p -> nodes[p.identifier] = spaces.getValue(NodeId.parse(p.address).namespaceIndex.toInt()).addPoint(p, types.getValue(p.identifier)) }
        config.actions.forEach { a ->
            require(nodes.keys.containsAll(a.updates.keys)) { "动作只能更新已配置点位" }
            a.updates.forEach { (id, value) -> types.getValue(id).convert(value) }
            spaces.getValue(NodeId.parse(a.objectAddress).namespaceIndex.toInt()).objectNode(a.objectAddress)
            spaces.getValue(NodeId.parse(a.methodAddress).namespaceIndex.toInt()).addAction(a, ::updateNodes)
        }
        config.events.forEach { event ->
            val id = NodeId.parse(event.sourceAddress)
            val source = if (id == NodeIds.Server) created.addressSpaceManager.getManagedNode(id).get() as UaObjectNode
                else spaces.getValue(id.namespaceIndex.toInt()).objectNode(event.sourceAddress)
            source.eventNotifier = ubyte(1)
        }
        created.startup().get(options.startupTimeoutMillis, TimeUnit.MILLISECONDS)
        connectionString = config.endpoint(port)
        running = true
    }
    @Synchronized private fun updateNodes(values: Map<String, Any>) {
        require(values.isNotEmpty() && nodes.keys.containsAll(values.keys)) { "只能更新已配置的模拟点位" }
        val prepared = values.mapValues { (id, value) -> types.getValue(id).convert(value) }
        prepared.forEach { (id, value) -> nodes.getValue(id).value = DataValue(Variant(value), StatusCode.GOOD, DateTime.now()) }
    }
    override suspend fun update(values: Map<String, Any>) { checkRunning(); updateNodes(values) }
    override suspend fun snapshot(): Map<String, Any> { checkRunning(); return nodes.mapValues { neutral(it.value.value.value().value()!!) } }
    override suspend fun emit(identifier: String, fields: Map<String, Any>) {
        checkRunning()
        val event = requireNotNull(config.events.find { it.identifier == identifier }) { "只能发送已声明事件" }
        require(fields.keys.all { it in setOf("Message", "Severity", "SourceName") })
        val severity = (fields["Severity"] ?: 1).toString().toBigDecimal().intValueExact().also { require(it in 0..1000) }
        val s = server!!
        val node = s.eventFactory.createEvent(NodeId(2, UUID.randomUUID()), NodeIds.BaseEventType)
        try {
            node.eventId = ByteString.of(UUID.randomUUID().toString().toByteArray())
            node.eventType = NodeIds.BaseEventType; node.sourceNode = NodeId.parse(event.sourceAddress)
            node.sourceName = (fields["SourceName"] ?: identifier).toString()
            node.time = DateTime.now(); node.receiveTime = DateTime.now()
            node.message = LocalizedText((fields["Message"] ?: identifier).toString()); node.severity = ushort(severity)
            s.eventNotifier.fire(node)
        } finally { node.delete() }
    }
    override suspend fun stop() {
        running = false
        server?.shutdown()?.get(10, TimeUnit.SECONDS)
        spaces.values.forEach { it.shutdown() }; spaces.clear(); server = null
    }
    companion object {
        suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice {
            val device = NodeDevice(configuration)
            try { device.open(options); return device } catch (error: Throwable) { runCatching { device.stop() }; throw error }
        }
    }
}
