package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.flow.emptyFlow
import site.addzero.biz.iot.assembly.generated.controller.IotAssemblyController
import site.addzero.biz.iot.assembly.generated.controller.IotThingDescriptionController
import site.addzero.iot.device.*
import site.addzero.iot.simulation.*
import site.addzero.platform.core.*
import site.addzero.platform.web.platformObjectMapper

internal class AssemblyTestContext(var tenant: Long? = null) : CallContextProvider {
    override val current get() = CallContext(null, tenant)
    override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
}

internal class AssemblyTestClient : DeviceClient {
    var writes = 0
    var value: Any = 12
    var failWrite = false
    override fun protocols() = listOf(DeviceProtocol("example", "Example", "example", setOf(DeviceOperation.READ, DeviceOperation.WRITE)))
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = Unit
    override suspend fun connect(connection: DeviceConnection): DeviceSession = object : DeviceSession {
        override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.WRITE)
        override suspend fun read(addresses: List<DeviceAddress>) = addresses.map { DeviceReading(it.key, value, "OK") }
        override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> {
            writes++
            if (failWrite) error("Example unknown write outcome")
            value = values.single().value
            return values.map { DeviceWriteResult(it.key, "OK") }
        }
        override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult = error("Unsupported")
        override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long) = emptyFlow<DeviceObservation>()
        override fun events(subscription: DeviceEventSubscription) = emptyFlow<DeviceObservation>()
        override suspend fun close() = Unit
    }
}

internal class AssemblyTestServices(val source: HikariDataSource = HikariDataSource()) {
    val mapper = platformObjectMapper()
    val context = AssemblyTestContext()
    val database = AssemblyDatabase(source, context)
    val models = ModelDocumentStore(database)
    val reader = AssemblyReader(database, models)
    val client = AssemblyTestClient()
    val writer = AssemblyWriter(database, models, reader, client)
    val telemetry = TelemetryStore(database)
    val queries = TelemetryQueries(database)
    val records = OperationStore(database)
    val operations = DeviceOperations(database, reader, records, client)
    private val simulator = object : DeviceSimulator {
        override fun protocols(): List<SimulationProtocol> = emptyList()
        override suspend fun start(configuration: SimulationConfiguration): SimulatedDevice = error("Unused")
    }
    fun controller(projectContext: CallContextProvider = context) = IotAssemblyController(reader, writer, models, client, simulator, queries, operations, records,
        IotThingDescriptionController(ThingDescriptionService(database, reader), reader, operations, queries, mapper),
        site.addzero.biz.iot.project.ProjectAccess(source, projectContext))
}

internal fun testAssemblyController() = AssemblyTestServices().controller()
