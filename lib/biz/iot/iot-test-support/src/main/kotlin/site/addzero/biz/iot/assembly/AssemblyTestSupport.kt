package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.flow.emptyFlow
import site.addzero.biz.iot.assembly.generated.controller.IotAssemblyController
import site.addzero.biz.iot.assembly.generated.controller.IotThingDescriptionController
import site.addzero.iot.device.*
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.platform.core.*
import site.addzero.platform.web.platformObjectMapper

class AssemblyTestContext(var tenant: Long? = null, var principal: LoginPrincipal? = null) : CallContextProvider {
    override val current get() = CallContext(principal, tenant)
    override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
}

class AssemblyTestClient : DeviceClient {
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

class AssemblyTestServices(val source: HikariDataSource = HikariDataSource()) {
    val mapper = platformObjectMapper()
    val context = AssemblyTestContext()
    val database = AssemblyDatabase(source, context)
    val models = ModelDocumentStore(database)
    val reader = AssemblyReader(database, models)
    val client = AssemblyTestClient()
    val catalog = ComponentCatalog(database, models)
    val writer = AssemblyWriter(database, models, reader, client, catalog)
    val telemetry = TelemetryStore(database)
    val queries = TelemetryQueries(database)
    val records = OperationStore(database)
    val sessions = DeviceSessionRegistry(client)
    val operations = DeviceOperations(database, reader, records, sessions)
    val effectiveModels = EffectiveModelService(database, reader)
    val projects = site.addzero.biz.iot.project.ProjectAccess(source, context)
    val mover = AssetProjectMover(database, projects, context)
    fun controller(projectContext: CallContextProvider = context) = IotAssemblyController(reader, writer, models, client, queries, operations, records,
        IotThingDescriptionController(ThingDescriptionService(database, reader), reader, operations, queries, mapper),
        site.addzero.biz.iot.project.ProjectAccess(source, projectContext),
        AssetProjectMover(database, site.addzero.biz.iot.project.ProjectAccess(source, projectContext), projectContext),
        effectiveModels)

    fun mover(projectContext: CallContextProvider = context) =
        AssetProjectMover(database, site.addzero.biz.iot.project.ProjectAccess(source, projectContext), projectContext)
}

fun testAssemblyController() = AssemblyTestServices().controller()
